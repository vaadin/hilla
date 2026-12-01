import type { ConnectClient, EndpointRequestInit, Subscription } from '@vaadin/hilla-frontend';
import type { SignalCommand } from './commands.js';
import { randomId } from './utils.js';

const ENDPOINT = 'SignalsHandler';

/**
 * An object that describes a data object to connect to the signal provider
 * service.
 */
export type ServerConnectionConfig = Readonly<{
  /**
   * The client instance to be used for communication.
   */
  client: ConnectClient;

  /**
   * The name of the signal provider service endpoint.
   */
  endpoint: string;

  /**
   * The name of the signal provider service method.
   */
  method: string;

  /**
   * Optional object with method call arguments to be sent to the endpoint
   * method that provides the signal when subscribing to it.
   */
  params?: Record<string, unknown>;
}>;

/**
 * A server connection manager.
 */
export class Connection {
  readonly config: ServerConnectionConfig;
  #id: string;
  #subscription?: Subscription<SignalCommand>;

  constructor(id: string, config: ServerConnectionConfig) {
    this.config = config;
    this.#id = id;
  }

  /**
   * The id that identifies this client to the server, for the current
   * subscription.
   * <p>
   * Each subscription after a disconnect gets a new id. The server ends a
   * subscription by its id, so if the end of a cancelled subscription is
   * processed after the next subscription has started, it must not end the
   * new one as well.
   */
  get id(): string {
    return this.#id;
  }

  get subscription(): Subscription<SignalCommand> | undefined {
    return this.#subscription;
  }

  /**
   * Checks whether there is a subscription through which the server can send
   * commands to this client.
   */
  isConnected(): boolean {
    return this.#subscription !== undefined;
  }

  connect(): Subscription<SignalCommand> {
    const { client, endpoint, method, params } = this.config;

    this.#subscription ??= client.subscribe(ENDPOINT, 'subscribe', {
      providerEndpoint: endpoint,
      providerMethod: method,
      clientSignalId: this.id,
      params,
    });

    return this.#subscription;
  }

  /**
   * Sends a command to the server. The outcome of the command arrives through
   * the subscription, so the caller has to subscribe first.
   */
  async send(command: SignalCommand, init?: EndpointRequestInit): Promise<void> {
    await this.config.client.call(
      ENDPOINT,
      'update',
      {
        clientSignalId: this.id,
        command,
      },
      init ?? { mute: true },
    );
  }

  disconnect(): void {
    if (!this.#subscription) {
      return;
    }

    this.#subscription.cancel();
    this.#subscription = undefined; // NOSONAR: client state uses undefined, not null
    this.#id = randomId();
  }
}
