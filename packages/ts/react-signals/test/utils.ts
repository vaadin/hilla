import type { Subscription } from '@vaadin/hilla-frontend';
import sinon from 'sinon';
import { createSnapshotCommand, type Node, type SignalCommand } from '../src/commands.js';
import { effect, FullStackSignal } from '../src/index.js';

export async function nextFrame(): Promise<void> {
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });
}

export function createSubscriptionStub(): sinon.SinonSpiedInstance<Subscription<SignalCommand>> {
  return sinon.spy<Subscription<SignalCommand>>({
    cancel() {},
    context() {
      return this;
    },
    onComplete() {
      return this;
    },
    onError() {
      return this;
    },
    onNext() {
      return this;
    },
    onSubscriptionLost() {
      return this;
    },
    onConnectionStateChange() {
      return this;
    },
  });
}

export function simulateReceivedChange(
  connectSubscriptionMock: sinon.SinonSpiedInstance<Subscription<SignalCommand>>,
  command: SignalCommand,
): void {
  const [onNextCallback] = connectSubscriptionMock.onNext.firstCall.args;
  onNextCallback(command);
}

/**
 * Plays the server's answer to a new subscription of the given signal: a
 * snapshot of the signal's current state. A full-stack signal holds commands
 * back until its subscription has delivered the snapshot.
 */
export function simulateSnapshot(signal: FullStackSignal<unknown>): void {
  const subscription = signal.tree.connection.subscription as
    | sinon.SinonSpiedInstance<Subscription<SignalCommand>>
    | undefined;
  if (!subscription) {
    throw new Error('The signal is not subscribed');
  }

  const nodes: Record<string, Node> = {};
  for (const [id, node] of signal.tree.nodes.peek()) {
    nodes[id] = {
      '@type': 'd',
      ...node,
      listChildren: [...node.listChildren],
      mapChildren: { ...node.mapChildren },
    };
  }

  // The last handler is the one of the subscription that was opened last
  const [onNextCallback] = subscription.onNext.lastCall.args;
  onNextCallback(createSnapshotCommand(nodes));
}

/**
 * Subscribes to a FullStackSignal or Signal via effect, collecting values.
 * Works with both `Signal<T>` and `FullStackSignal<T>` since both have `.value`.
 * When this opens the subscription of a full-stack signal, the server's
 * snapshot is simulated as well (see {@link simulateSnapshot}).
 */
export function subscribeToSignalViaEffect<T>(signal: { readonly value: T }): Array<T | undefined> {
  const wasConnected = signal instanceof FullStackSignal && signal.tree.connection.isConnected();
  const results: Array<T | undefined> = [];
  effect(() => {
    results.push(signal.value);
  });
  if (signal instanceof FullStackSignal && !wasConnected && signal.tree.connection.isConnected()) {
    simulateSnapshot(signal);
  }
  return results;
}
