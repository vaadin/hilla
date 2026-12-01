import type { ActionOnLostSubscription } from '@vaadin/hilla-frontend';
import {
  isSnapshotCommand,
  isTransactionCommand,
  type Id,
  type SignalCommand,
  type SnapshotCommand,
} from './commands.js';
import { Connection, type ServerConnectionConfig } from './Connection.js';
import { batch, computed, signal, type ReadonlySignal, type Signal } from './core.js';
import { applyCommand, emptyTree, snapshotToTree, type NodeTree } from './NodeTree.js';
import type { Operation } from './Operation.js';

type OperationHandlers = Readonly<{
  resolve(): void;
  reject(reason: unknown): void;
}>;

/**
 * Checks whether the given snapshot already contains the given command, based
 * on the nodes it has created or last updated.
 */
function isContainedIn(snapshot: SnapshotCommand, command: SignalCommand): boolean {
  const ids = new Set<Id>();
  const collect = (c: SignalCommand) => {
    ids.add(c.commandId);
    if (isTransactionCommand(c)) {
      c.commands.forEach(collect);
    }
  };
  collect(command);

  return Object.entries(snapshot.nodes).some(
    ([nodeId, node]) => ids.has(nodeId) || (node.lastUpdate != null && ids.has(node.lastUpdate)),
  );
}

/**
 * The shared state behind one or more full-stack signals.
 * <p>
 * The tree keeps a confirmed state, i.e. the last state that the server has
 * acknowledged, together with a queue of commands that have been submitted but
 * not yet confirmed. The visible state is the confirmed state with all
 * unconfirmed commands replayed on top of it, which gives latency compensation:
 * a local change is visible immediately, and it disappears again if the server
 * rejects it. This mirrors how `AsynchronousSignalTree` works on the server.
 * <p>
 * All signals that belong to the same server-side signal share one tree
 * instance, so a child signal stays up to date without needing a connection of
 * its own.
 *
 * @internal
 */
export class SignalTree {
  /**
   * The connection used to communicate with the server.
   */
  readonly connection: Connection;

  /**
   * The visible state of the tree: the confirmed state with all unconfirmed
   * commands applied on top of it.
   */
  readonly nodes: ReadonlySignal<NodeTree>;

  /**
   * Defines whether there are commands that are waiting for a server response.
   */
  readonly pending: ReadonlySignal<boolean>;

  /**
   * The error of the latest failed command, if any.
   */
  readonly error: ReadonlySignal<Error | undefined>;

  readonly #confirmed: Signal<NodeTree>;
  readonly #unconfirmed: Signal<readonly SignalCommand[]> = signal<readonly SignalCommand[]>([]);
  readonly #error: Signal<Error | undefined> = signal<Error | undefined>(undefined);
  readonly #operations = new Map<Id, OperationHandlers>();

  /**
   * Whether the visible state has watchers, i.e. whether the subscription has
   * to stay open regardless of commands that wait for confirmation.
   */
  #watched = false;

  /**
   * Whether the current subscription has delivered its snapshot. The server
   * only sends the outcome of a command to the clients that are subscribed
   * when it processes the command, and the snapshot shows that this client is
   * one of them.
   */
  #ready = false;

  /**
   * Commands that are waiting for the subscription to become ready before
   * they are sent.
   */
  #outbox: SignalCommand[] = [];

  constructor(id: string, config: ServerConnectionConfig, defaultValue?: unknown) {
    this.connection = new Connection(id, config);
    // The default value is used until the server has sent the actual value, so
    // that commands are applied on top of something meaningful right away
    this.#confirmed = signal(emptyTree(defaultValue));

    this.nodes = computed(
      () => {
        let tree = this.#confirmed.value;

        for (const command of this.#unconfirmed.value) {
          const next = applyCommand(tree, command);
          // A command that is no longer applicable is skipped rather than
          // discarding the whole queue: the remaining commands are still the
          // best guess of what the state will be
          if (next) {
            tree = next;
          }
        }

        return tree;
      },
      {
        watched: () => {
          this.#watched = true;
          this.#connect();
        },
        unwatched: () => {
          this.#watched = false;
          this.#releaseConnection();
        },
      },
    );

    this.pending = computed(() => this.#unconfirmed.value.length > 0);
    this.error = computed(() => this.#error.value);
  }

  /**
   * Submits a command to the server and applies it optimistically until the
   * server either confirms or rejects it.
   * <p>
   * The outcome of a command always arrives through the subscription, so the
   * tree subscribes for as long as some command waits for it, also when
   * nothing watches the signal. The command is sent once the subscription has
   * delivered its snapshot, which guarantees that the server sends the outcome
   * to this client.
   *
   * @param command - The command to submit
   * @returns An operation whose result is resolved when the command is
   * confirmed and rejected when the server rejects it
   */
  submit(command: SignalCommand): Operation {
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    this.#operations.set(command.commandId, { resolve, reject });

    // Reacting to a rejected command is optional, so the promise is always
    // handled here to avoid unhandled rejections
    promise.catch(() => {});

    this.#unconfirmed.value = [...this.#unconfirmed.peek(), command];
    this.#error.value = undefined; // NOSONAR: client state uses undefined, not null

    if (this.#ready) {
      this.#send(command);
    } else {
      this.#outbox.push(command);
      this.#connect();
    }

    return { result: promise };
  }

  /**
   * Handles a command that has been processed by the server.
   */
  handleCommand(command: SignalCommand): void {
    if (isSnapshotCommand(command)) {
      this.#handleSnapshot(command);
    } else if (command.accepted === false) {
      // The command was rejected, so dropping it from the queue reverts the
      // optimistically applied change
      this.#fail(command.commandId, new Error(command.reason ?? 'The command was rejected by the server'));
    } else {
      this.#confirm(command);
    }

    this.#releaseConnection();
  }

  #handleSnapshot(snapshot: SnapshotCommand): void {
    batch(() => {
      this.#confirmed.value = snapshotToTree(snapshot.nodes);

      // The other commands that are still unconfirmed are kept in the queue
      // and replayed on top of the snapshot, the same way as the server does.
      // A command that the snapshot already contains has been processed while
      // this client wasn't subscribed, e.g. while the subscription was being
      // restored, so its own confirmation never arrives.
      for (const command of this.#unconfirmed.peek()) {
        if (isContainedIn(snapshot, command)) {
          this.#dequeue(command.commandId);
          this.#settle(command.commandId);
        }
      }
    });

    this.#ready = true;
    const outbox = this.#outbox;
    this.#outbox = [];
    outbox.forEach((command) => this.#send(command));
  }

  #confirm(command: SignalCommand): void {
    const next = applyCommand(this.#confirmed.peek(), command);

    batch(() => {
      if (next) {
        this.#confirmed.value = next;
      }
      this.#dequeue(command.commandId);
      this.#settle(command.commandId);
    });

    if (!next) {
      // The server has applied a command that this client can't apply, so the
      // confirmed state no longer matches the server. A new subscription
      // brings a fresh snapshot.
      // eslint-disable-next-line no-console
      console.warn(
        `Could not apply the confirmed ${command['@type']} command ${command.commandId}, reloading the signal state`,
      );
      this.#reconnect();
    }
  }

  #send(command: SignalCommand): void {
    this.connection.send(command).catch((error: unknown) => {
      this.#fail(command.commandId, error instanceof Error ? error : new Error(String(error)));
      this.#releaseConnection();
    });
  }

  #fail(commandId: Id, reason: Error): void {
    if (!this.#operations.has(commandId)) {
      return;
    }

    batch(() => {
      this.#error.value = reason;
      this.#dequeue(commandId);
      this.#settle(commandId, reason);
    });
  }

  #dequeue(commandId: Id): void {
    const queue = this.#unconfirmed.peek();
    const remaining = queue.filter((command) => command.commandId !== commandId);

    if (remaining.length !== queue.length) {
      this.#unconfirmed.value = remaining;
    }
  }

  #settle(commandId: Id, reason?: Error): void {
    const operation = this.#operations.get(commandId);
    if (!operation) {
      return;
    }

    this.#operations.delete(commandId);

    if (reason) {
      operation.reject(reason);
    } else {
      operation.resolve();
    }
  }

  #connect(): void {
    if (this.connection.isConnected()) {
      return;
    }

    this.#ready = false;
    this.connection
      .connect()
      .onSubscriptionLost(() => {
        // Commands are held back until the new subscription has delivered its
        // snapshot
        this.#ready = false;
        return 'resubscribe' as ActionOnLostSubscription;
      })
      .onNext((command: SignalCommand) => this.handleCommand(command))
      .onComplete(() => this.#handleSubscriptionComplete())
      .onError((message: string) => this.#handleSubscriptionError(new Error(message)));
  }

  #handleSubscriptionComplete(): void {
    // The server has ended the subscription, so commands can't be sent
    // through it anymore. A new subscription is needed if the signal is still
    // in use.
    this.connection.disconnect();
    this.#ready = false;
    this.#connectIfNeeded();
  }

  #handleSubscriptionError(reason: Error): void {
    // The subscription has ended, so none of the commands that wait for it
    // can get an outcome anymore
    this.connection.disconnect();
    this.#ready = false;
    this.#outbox = [];

    batch(() => {
      this.#error.value = reason;
      for (const command of this.#unconfirmed.peek()) {
        this.#settle(command.commandId, reason);
      }
      this.#unconfirmed.value = [];
    });
  }

  #reconnect(): void {
    this.connection.disconnect();
    this.#ready = false;
    // Without watchers or waiting commands, the next subscription loads the
    // state anyway
    this.#connectIfNeeded();
  }

  #connectIfNeeded(): void {
    if (this.#watched || this.#unconfirmed.peek().length > 0) {
      this.#connect();
    }
  }

  /**
   * Closes the subscription once nothing watches the signal and no command
   * waits for an outcome anymore.
   */
  #releaseConnection(): void {
    if (!this.#watched && this.#unconfirmed.peek().length === 0 && this.connection.isConnected()) {
      this.connection.disconnect();
      this.#ready = false;
    }
  }
}
