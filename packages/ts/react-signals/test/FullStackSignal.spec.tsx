/* eslint-disable @typescript-eslint/unbound-method */
import { render, cleanup } from '@testing-library/react';
import { ActionOnLostSubscription, ConnectClient, type Subscription } from '@vaadin/hilla-frontend';
import chaiAsPromised from 'chai-as-promised';
import chaiLike from 'chai-like';
import sinon from 'sinon';
import sinonChai from 'sinon-chai';
import { afterEach, beforeEach, chai, describe, expect, it } from 'vitest';
import type { Node, SignalCommand } from '../src/commands.js';
import {
  createIncrementCommand,
  createSetCommand,
  createSnapshotCommand,
  createTransactionCommand,
} from '../src/commands.js';
import { effect, ListSignal, NumberSignal } from '../src/index.js';
import { createSubscriptionStub, nextFrame, simulateReceivedChange, subscribeToSignalViaEffect } from './utils.js';

chai.use(sinonChai);
chai.use(chaiLike);
chai.use(chaiAsPromised);

describe('@vaadin/hilla-react-signals', () => {
  describe('FullStackSignal', () => {
    function simulateResubscription(
      connectSubscriptionMock: sinon.SinonSpiedInstance<Subscription<SignalCommand>>,
      client: sinon.SinonStubbedInstance<ConnectClient>,
    ) {
      const [onSubscriptionLostCallback] = connectSubscriptionMock.onSubscriptionLost.firstCall.args;
      // eslint-disable-next-line @typescript-eslint/no-unsafe-call
      if (onSubscriptionLostCallback() === ActionOnLostSubscription.RESUBSCRIBE) {
        client.subscribe('TestEndpoint', 'testMethod');
      }
    }

    let client: sinon.SinonStubbedInstance<ConnectClient>;
    let subscription: sinon.SinonSpiedInstance<Subscription<SignalCommand>>;
    let signal: NumberSignal;

    beforeEach(() => {
      client = sinon.createStubInstance(ConnectClient);
      client.call.resolves();

      subscription = createSubscriptionStub();
      // Mock the subscribe method
      client.subscribe.returns(subscription);

      signal = new NumberSignal(undefined, { client, endpoint: 'TestEndpoint', method: 'testMethod' });
      client.call.resetHistory();
    });

    afterEach(() => {
      cleanup();
      sinon.resetHistory();
    });

    it('should create signal instance of type NumberSignal', () => {
      expect(signal).to.be.instanceOf(NumberSignal);
      expect(signal.value).to.be.undefined;
    });

    it('should not subscribe to signal provider endpoint before being subscribed to', () => {
      expect(client.subscribe).not.to.have.been.called;
    });

    it('should subscribe to signal provider endpoint only after being subscribed to', () => {
      expect(client.subscribe).not.to.have.been.called;

      subscribeToSignalViaEffect(signal);

      expect(client.subscribe).to.be.have.been.calledOnce;
      expect(client.subscribe).to.have.been.calledWith('SignalsHandler', 'subscribe', {
        clientSignalId: signal.tree.connection.id,
        providerEndpoint: 'TestEndpoint',
        providerMethod: 'testMethod',
        params: undefined,
      });
    });

    it('should retain and send the params passed to the config at the time of creating the signal', () => {
      signal = new NumberSignal(undefined, {
        client,
        endpoint: 'TestEndpoint',
        method: 'testMethod',
        params: { foo: 'bar', baz: true },
      });
      subscribeToSignalViaEffect(signal);

      expect(client.subscribe).to.be.have.been.calledOnce;
      expect(client.subscribe).to.have.been.calledWith('SignalsHandler', 'subscribe', {
        clientSignalId: signal.tree.connection.id,
        providerEndpoint: 'TestEndpoint',
        providerMethod: 'testMethod',
        params: { foo: 'bar', baz: true },
      });
    });

    it('should publish updates to signals handler endpoint', () => {
      subscribeToSignalViaEffect(signal);

      signal.value = 42;

      expect(client.call).to.be.have.been.calledOnce;
      expect(client.call).to.have.been.calledWithMatch(
        'SignalsHandler',
        'update',
        {
          clientSignalId: signal.tree.connection.id,
          command: { '@type': 'set', value: 42 },
        },
        { mute: true },
      );
    });

    it('should not subscribe on the fly when updating if already subscribed', () => {
      subscribeToSignalViaEffect(signal);
      client.subscribe.resetHistory();
      signal.value = 42;
      expect(client.subscribe).not.to.have.been.called;
      expect(client.call).to.have.been.calledOnce;
    });

    it("should update signal's value based on the received event", () => {
      expect(signal.value).to.be.undefined;

      subscribeToSignalViaEffect(signal);

      // Simulate the command received from the server:
      const nodes = {
        '': {
          '@type': 'ValueSignal',
          parent: null,
          lastUpdate: null,
          scopeOwner: null,
          value: 42,
          listChildren: [],
          mapChildren: {},
        },
      };
      const snapshotCommand = createSnapshotCommand(nodes);
      simulateReceivedChange(subscription, snapshotCommand);

      // Check if the signal value is updated:
      expect(signal.value).to.equal(42);
    });

    it('should subscribe to the signal provider endpoint when rendered in JSX', async () => {
      expect(client.subscribe).not.to.have.been.called;

      render(<span>Value is {signal}</span>);
      await nextFrame();

      expect(client.subscribe).to.be.have.been.calledOnce;
      expect(client.subscribe).to.have.been.calledWith('SignalsHandler', 'subscribe', {
        clientSignalId: signal.tree.connection.id,
        providerEndpoint: 'TestEndpoint',
        providerMethod: 'testMethod',
        params: undefined,
      });
    });

    it('should re-render when the value is updated', async () => {
      const numberSignal = signal;

      const result = render(<span>Value is {numberSignal}</span>);
      await nextFrame();

      const nodes = {
        '': {
          '@type': 'ValueSignal',
          parent: null,
          lastUpdate: null,
          scopeOwner: null,
          value: 42,
          listChildren: [],
          mapChildren: {},
        },
      };
      simulateReceivedChange(subscription, createSnapshotCommand(nodes));
      await nextFrame();
      expect(result.container.textContent).to.equal('Value is 42');

      simulateReceivedChange(subscription, createSetCommand('', 99));
      await nextFrame();
      expect(result.container.textContent).to.equal('Value is 99');
    });

    it('should subscribe using client', () => {
      subscribeToSignalViaEffect(signal);

      expect(client.subscribe).to.be.have.been.calledOnce;
      expect(client.subscribe).to.have.been.calledWith('SignalsHandler', 'subscribe', {
        clientSignalId: signal.tree.connection.id,
        providerEndpoint: 'TestEndpoint',
        providerMethod: 'testMethod',
        params: undefined,
      });
    });

    it('should publish the new value to the server when set', () => {
      subscribeToSignalViaEffect(signal);

      signal.value = 42;
      expect(client.call).to.have.been.calledOnce;
      expect(client.call).to.have.been.calledWithMatch(
        'SignalsHandler',
        'update',
        {
          command: { '@type': 'set', value: 42 },
        },
        { mute: true },
      );

      signal.value = 1;
      expect(client.call).to.have.been.calledTwice;
      expect(client.call).to.have.been.calledWithMatch(
        'SignalsHandler',
        'update',
        {
          command: { '@type': 'set', value: 1 },
        },
        { mute: true },
      );

      const [, , params] = client.call.firstCall.args;
      expect(params!.command).to.have.property('commandId');
    });

    it('should provide a way to access connection errors', async () => {
      const error = new Error('Server error');
      client.call.rejects(error);

      subscribeToSignalViaEffect(signal);
      signal.value = 42;
      // Waiting for the ConnectionClient#call promise to resolve.
      await nextFrame();

      expect(signal.error).to.be.like({ value: error });

      // No error after the correct update
      client.call.resolves();
      signal.value = 50;
      await nextFrame();
      expect(signal.error).to.be.like({ value: undefined });
    });

    it('should be pending until the change is confirmed by the server', async () => {
      subscribeToSignalViaEffect(signal);

      expect(signal.pending).to.be.like({ value: false });
      signal.value = 42;
      expect(signal.pending).to.be.like({ value: true });

      // The call itself completing is not a confirmation: the change is only
      // confirmed once the server sends the command back
      await nextFrame();
      expect(signal.pending).to.be.like({ value: true });

      const [, , params] = client.call.firstCall.args;
      const { commandId } = params!.command as { commandId: string };
      simulateReceivedChange(subscription, { ...createSetCommand('', 42), commandId });

      expect(signal.pending).to.be.like({ value: false });
    });

    it('should provide an internal server subscription', () => {
      subscribeToSignalViaEffect(signal);
      expect(signal.tree.connection.subscription).to.equal(subscription);
    });

    it('should disconnect from the server', () => {
      subscribeToSignalViaEffect(signal);
      signal.tree.connection.disconnect();
      expect(subscription.cancel).to.have.been.calledOnce;
    });

    it('should throw an error when the server call fails', () => {
      client.call.rejects(new Error('Server error'));
      subscribeToSignalViaEffect(signal);
      signal.value = 42;
    });

    it('should resubscribe when reconnecting', () => {
      subscribeToSignalViaEffect(signal);
      simulateResubscription(subscription, client);

      expect(client.subscribe).to.be.have.been.calledTwice;
    });

    it('should skip an unconfirmed command that does not apply but keep the others', () => {
      const numberSignal = new NumberSignal(undefined, { client, endpoint: 'TestEndpoint', method: 'testMethod' });
      subscribeToSignalViaEffect(numberSignal);

      // Receive a snapshot setting value to a string (non-numeric)
      const nodes = {
        '': {
          '@type': 'ValueSignal',
          parent: null,
          lastUpdate: null,
          scopeOwner: null,
          value: 'not-a-number',
          listChildren: [],
          mapChildren: {},
        },
      };
      simulateReceivedChange(subscription, createSnapshotCommand(nodes));

      // The increment cannot be applied to a non-numeric value, so it is
      // skipped, but the set that follows it is still applied
      numberSignal.incrementBy(5);
      expect(numberSignal.value as unknown).to.equal('not-a-number');

      numberSignal.set(7);
      expect(numberSignal.value).to.equal(7);
    });

    it('should support valueOf, toString, and toJSON', () => {
      const numberSignal = new NumberSignal(42, { client, endpoint: 'TestEndpoint', method: 'testMethod' });
      expect(numberSignal.valueOf()).to.equal(42);
      expect(numberSignal.toString()).to.equal('42');
      expect(numberSignal.toJSON()).to.equal(42);
    });

    it('should not throw when disconnecting without active subscription', () => {
      // signal has not been subscribed to yet
      expect(() => signal.tree.connection.disconnect()).not.to.throw();
    });

    it('should wrap non-Error rejection as Error', async () => {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      client.call.returns(Promise.reject(42));

      subscribeToSignalViaEffect(signal);
      signal.value = 42;
      await nextFrame();

      expect(signal.error.value).to.be.instanceOf(Error);
      expect(signal.error.value?.message).to.equal('42');
    });

    it('should peek at the value without subscribing', () => {
      const numberSignal = new NumberSignal(42, { client, endpoint: 'TestEndpoint', method: 'testMethod' });
      expect(numberSignal.peek()).to.equal(42);
    });

    it('should represent the root node of its own tree', () => {
      const other = new NumberSignal(undefined, { client, endpoint: 'TestEndpoint', method: 'testMethod' });

      expect(signal.id).to.equal('');
      expect(other.id).to.equal('');
      // Each signal talks to the server on its own connection
      expect(signal.tree).to.not.equal(other.tree);
      expect(signal.tree.connection.id).to.not.equal(other.tree.connection.id);
    });

    describe('connection', () => {
      // The server answers each new subscription with a snapshot of its state
      function receive(command: SignalCommand): void {
        const [onNext] = subscription.onNext.lastCall.args;
        onNext(command);
      }

      function rootNode(): Node {
        return {
          '@type': 'd',
          parent: null,
          lastUpdate: null,
          scopeOwner: null,
          listChildren: [],
          mapChildren: {},
        };
      }

      function serverSnapshot(value: number, lastUpdate: string | null = null): SignalCommand {
        return createSnapshotCommand({ '': { ...rootNode(), lastUpdate, value } });
      }

      let lastSeen: number | undefined;

      function watch(): () => void {
        return effect(() => {
          lastSeen = signal.value;
        });
      }

      function sentCommand(index = 0): SignalCommand {
        const [, , params] = client.call.getCall(index).args;
        return params!.command as SignalCommand;
      }

      it('should send a command only after the subscription has delivered its snapshot', () => {
        watch();
        signal.incrementBy(1);

        expect(client.call).not.to.have.been.called;

        receive(serverSnapshot(5));

        expect(client.call).to.have.been.calledOnce;
        expect(sentCommand()).to.include({ '@type': 'inc', delta: 1 });
        expect(signal.value).to.equal(6);
      });

      it('should confirm a change made while unwatched through a subscription that ends with it', async () => {
        const { result } = signal.incrementBy(1);
        expect(client.subscribe).to.have.been.calledOnce;

        receive(serverSnapshot(0));
        expect(subscription.cancel).not.to.have.been.called;

        receive({ ...sentCommand(), accepted: true });

        await expect(result).to.be.fulfilled;
        expect(signal.value).to.equal(1);
        expect(signal.pending.value).to.be.false;
        expect(subscription.cancel).to.have.been.calledOnce;
      });

      it('should reject a change made while unwatched when the server rejects it', async () => {
        const { result } = signal.incrementBy(1);
        receive(serverSnapshot(0));

        receive({ ...sentCommand(), accepted: false, reason: 'Not allowed' });

        await expect(result).to.be.rejectedWith('Not allowed');
        expect(signal.value).to.equal(0);
        expect(subscription.cancel).to.have.been.calledOnce;
      });

      it('should keep the subscription and apply a change once when a watcher arrives while it is in flight', () => {
        signal.incrementBy(1);
        receive(serverSnapshot(0));

        subscribeToSignalViaEffect(signal);
        receive({ ...sentCommand(), accepted: true });

        expect(client.subscribe).to.have.been.calledOnce;
        expect(subscription.cancel).not.to.have.been.called;
        expect(signal.value).to.equal(1);
      });

      it('should stay subscribed until a change is settled when the last watcher leaves', () => {
        const dispose = watch();
        receive(serverSnapshot(0));
        signal.incrementBy(1);

        dispose();
        expect(subscription.cancel).not.to.have.been.called;

        const increment = sentCommand();
        receive({ ...increment, accepted: true });
        expect(subscription.cancel).to.have.been.calledOnce;

        // Watching again gets the server's state, which contains the change
        watch();
        expect(client.subscribe).to.have.been.calledTwice;
        receive(serverSnapshot(1, increment.commandId));
        expect(lastSeen).to.equal(1);
      });

      it('should settle a command that the snapshot of a restored subscription already contains', async () => {
        watch();
        receive(serverSnapshot(0));
        const { result } = signal.incrementBy(1);
        const increment = sentCommand();

        const [onSubscriptionLost] = subscription.onSubscriptionLost.lastCall.args;
        onSubscriptionLost();
        receive(serverSnapshot(1, increment.commandId));

        await expect(result).to.be.fulfilled;
        expect(signal.pending.value).to.be.false;
        expect(signal.value).to.equal(1);
      });

      it('should settle a command that created a node in the snapshot of a restored subscription', async () => {
        const list = new ListSignal<string>({ client, endpoint: 'TestEndpoint', method: 'testMethod' });
        list.tree.nodes.subscribe(() => {});
        receive(createSnapshotCommand({ '': rootNode() }));
        const { result } = list.insertLast('Alice');
        const insert = sentCommand();

        const [onSubscriptionLost] = subscription.onSubscriptionLost.lastCall.args;
        onSubscriptionLost();
        receive(
          createSnapshotCommand({
            '': { ...rootNode(), lastUpdate: 'later', listChildren: [insert.commandId] },
            [insert.commandId]: { ...rootNode(), parent: '', lastUpdate: 'later', value: 'Alicia' },
          }),
        );

        await expect(result).to.be.fulfilled;
        expect(list.pending.value).to.be.false;
        expect(list.value.map((entry) => entry.value)).to.deep.equal(['Alicia']);
      });

      it('should settle a transaction when the snapshot contains one of its commands', async () => {
        watch();
        receive(serverSnapshot(0));
        const increment = createIncrementCommand('', 1);
        const { result } = signal.tree.submit(createTransactionCommand([increment]));

        const [onSubscriptionLost] = subscription.onSubscriptionLost.lastCall.args;
        onSubscriptionLost();
        receive(serverSnapshot(1, increment.commandId));

        await expect(result).to.be.fulfilled;
        expect(signal.value).to.equal(1);
      });

      it('should hold back commands while the subscription is restored', () => {
        watch();
        receive(serverSnapshot(0));

        const [onSubscriptionLost] = subscription.onSubscriptionLost.lastCall.args;
        onSubscriptionLost();
        signal.incrementBy(1);
        expect(client.call).not.to.have.been.called;
        // A command that waits is still visible
        expect(signal.value).to.equal(1);

        receive(serverSnapshot(0));
        expect(client.call).to.have.been.calledOnce;
      });

      it('should unsubscribe when sending a change made while unwatched fails', async () => {
        client.call.rejects(new Error('Network error'));
        const { result } = signal.incrementBy(1);
        receive(serverSnapshot(0));

        await expect(result).to.be.rejectedWith('Network error');
        expect(subscription.cancel).to.have.been.calledOnce;
        expect(signal.pending.value).to.be.false;
      });

      it('should subscribe again when the server completes the subscription of a watched signal', () => {
        watch();
        receive(serverSnapshot(0));

        const [onComplete] = subscription.onComplete.lastCall.args;
        onComplete();
        expect(client.subscribe).to.have.been.calledTwice;

        // Commands wait for the snapshot of the new subscription
        signal.incrementBy(1);
        expect(client.call).not.to.have.been.called;
        receive(serverSnapshot(0));
        expect(client.call).to.have.been.calledOnce;
      });

      it('should use a new client signal id for each subscription', () => {
        watch();
        receive(serverSnapshot(0));
        const subscribedId = (index: number) =>
          (client.subscribe.getCall(index).args[2] as { clientSignalId: string }).clientSignalId;

        const [onComplete] = subscription.onComplete.lastCall.args;
        onComplete();
        expect(subscribedId(1)).to.not.equal(subscribedId(0));

        receive(serverSnapshot(0));
        signal.incrementBy(1);
        const [, , updateParams] = client.call.firstCall.args;
        expect(updateParams!.clientSignalId).to.equal(subscribedId(1));
      });

      it('should reject the waiting commands when the subscription fails', async () => {
        const { result } = signal.incrementBy(1);

        const [onError] = subscription.onError.lastCall.args;
        onError('Access denied');

        await expect(result).to.be.rejectedWith('Access denied');
        expect(signal.error.value?.message).to.equal('Access denied');
        expect(signal.pending.value).to.be.false;
        expect(client.call).not.to.have.been.called;
      });

      it('should load the state again when a confirmed command cannot be applied', () => {
        const warn = sinon.stub(console, 'warn');
        try {
          watch();
          receive(serverSnapshot(0));

          receive({ ...createSetCommand('missing-node', 1), accepted: true });

          expect(warn).to.have.been.calledOnce;
          expect(subscription.cancel).to.have.been.calledOnce;
          expect(client.subscribe).to.have.been.calledTwice;
        } finally {
          warn.restore();
        }
      });
    });
  });
});
