/*
 * Copyright 2000-2025 Vaadin Ltd.
 *
 * Licensed under the Apache License, Version 2.0 (the "License"); you may not
 * use this file except in compliance with the License. You may obtain a copy of
 * the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS, WITHOUT
 * WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the
 * License for the specific language governing permissions and limitations under
 * the License.
 */
package com.vaadin.hilla.signals.internal;

import java.util.HashMap;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Sinks;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

import com.vaadin.flow.shared.Registration;
import com.vaadin.flow.signals.Id;
import com.vaadin.flow.signals.SignalCommand;
import com.vaadin.flow.signals.shared.AbstractSharedSignal;
import com.vaadin.flow.signals.shared.SignalUtils;
import com.vaadin.flow.signals.shared.impl.CommandResult;
import com.vaadin.flow.signals.shared.impl.SignalTree;

/**
 * A proxy for a signal instance that allows subscribing to it and submitting
 * commands.
 * <p>
 * This is internal API and should not be used outside the framework.
 */
public class InternalSignal {

    // ClientSignalId -> Subscriber's sink
    private final Map<String, Sinks.Many<JsonNode>> subscribers = new HashMap<>();

    private final AbstractSharedSignal<?> signal;
    private final SignalTree tree;
    private Registration treeSubscriptionCanceler;

    // Commands in processing, mapping commandId -> clientSignalId
    private final Map<Id, ObjectNode> inProgressCommands = new HashMap<>();
    // Lookup for clientSignalId by commandId
    private final Map<Id, String> commandsOfSubscribers = new HashMap<>();
    private final ObjectMapper objectMapper;

    public InternalSignal(AbstractSharedSignal<?> signal,
            ObjectMapper objectMapper) {
        this.signal = signal;
        this.tree = SignalUtils.treeOf(signal);
        this.objectMapper = objectMapper;
    }

    public Id id() {
        return tree.id();
    }

    /**
     * Subscribes to the signal.
     *
     * @param clientSignalId
     *            the clientSignalId associated with the signal to update
     * @return a Flux of JSON events
     */
    public Flux<JsonNode> subscribe(String clientSignalId) {
        Sinks.Many<JsonNode> sink = Sinks.many().unicast()
                .onBackpressureBuffer();
        return sink.asFlux().doOnSubscribe(ignore -> {
            tree.getLock().lock();
            try {
                getLogger().debug("New Flux subscription...");
                subscribers.put(clientSignalId, sink);
                if (treeSubscriptionCanceler == null) {
                    treeSubscriptionCanceler = tree
                            .subscribeToProcessed(this::notifySubscribers);
                }
                // TODO: the targetNodeId is ZERO for single-valued signals:
                var setCommand = new SignalCommand.SnapshotCommand(Id.random(),
                        SignalUtils.treeOf(signal).confirmed().nodes());
                sink.tryEmitNext(objectMapper.valueToTree(setCommand));
            } finally {
                tree.getLock().unlock();
            }
        }).doFinally(ignore -> {
            tree.getLock().lock();
            try {
                getLogger().debug("Unsubscribing from Signal...");
                // A new subscription with the same client signal id may have
                // replaced this one already, and it has to be kept
                subscribers.remove(clientSignalId, sink);
                if (subscribers.isEmpty()) {
                    getLogger().debug(
                            "No more subscribers, canceling tree subscription");
                    assert treeSubscriptionCanceler != null;
                    treeSubscriptionCanceler.remove();
                    treeSubscriptionCanceler = null;
                }
            } finally {
                tree.getLock().unlock();
            }
        });
    }

    private void notifySubscribers(SignalCommand processedCommand,
            CommandResult result) {
        var submittedCommand = inProgressCommands
                .remove(processedCommand.commandId());
        // A command that originates on the server, e.g. from signal.set() in
        // Java, has not been submitted by any client, so there is no JSON to
        // reuse and it has to be serialized from the processed command:
        ObjectNode commandToEmit = submittedCommand != null ? submittedCommand
                : objectMapper.valueToTree(processedCommand);

        // The client applies a command optimistically when submitting it, so it
        // needs to know whether the command was accepted to be able to revert
        // it again:
        commandToEmit.put("accepted", result.accepted());
        if (result instanceof CommandResult.Reject reject) {
            commandToEmit.put("reason", reject.reason());
        }

        if (result.accepted()) {
            subscribers.entrySet().removeIf(
                    client -> tryEmitCommandToSubscriber(commandToEmit,
                            client.getKey(), client.getValue()));
        } else {
            // only notify the client that issued the failed command
            String clientSignalId = commandsOfSubscribers
                    .get(processedCommand.commandId());
            if (clientSignalId == null) {
                getLogger().debug(
                        "No client signal id found for command id {}, skipping notification.",
                        processedCommand.commandId());
                return;
            }

            // The client's subscription can have ended while the command was
            // being processed
            Sinks.Many<JsonNode> clientSink = subscribers.get(clientSignalId);
            if (clientSink == null) {
                getLogger().debug(
                        "Client signal id {} is not subscribed, skipping notification of rejected command {}.",
                        clientSignalId, processedCommand.commandId());
            } else if (tryEmitCommandToSubscriber(commandToEmit, clientSignalId,
                    clientSink)) {
                // remove the subscriber if it failed to emit to:
                subscribers.remove(clientSignalId);
            }
        }
        commandsOfSubscribers.remove(processedCommand.commandId());
    }

    private boolean tryEmitCommandToSubscriber(ObjectNode processedCommand,
            String clientSignalId, Sinks.Many<JsonNode> clientSink) {
        boolean failure = clientSink.tryEmitNext(processedCommand).isFailure();
        if (failure) {
            getLogger().debug(
                    "Failed to emit notification to client with signal id {} and command {}",
                    clientSignalId, processedCommand.get("commandId"));
        }
        return failure;
    }

    /**
     * Submits an commandJson to the signal and notifies subscribers about the
     * change of the signal value.
     *
     * @param clientSignalId
     *            the clientSignalId associated with the signal to update
     * @param commandJson
     *            the command to submit in JSON format
     */
    public void submit(String clientSignalId, ObjectNode commandJson) {
        tree.getLock().lock();
        try {
            SignalCommand command = objectMapper.treeToValue(commandJson,
                    SignalCommand.class);
            inProgressCommands.put(command.commandId(), commandJson);
            commandsOfSubscribers.put(command.commandId(), clientSignalId);
            tree.commitSingleCommand(command);
        } catch (IllegalArgumentException | JacksonException ex) {
            getLogger().error("Failed to process command for signal {}: {}",
                    signal.getClass().getName(), ex.getMessage(), ex);
        } finally {
            tree.getLock().unlock();
        }
    }

    private Logger getLogger() {
        return LoggerFactory.getLogger(InternalSignal.class);
    }
}
