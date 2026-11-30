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
package com.vaadin.hilla.push;

import jakarta.servlet.ServletContext;

import java.security.Principal;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;
import java.util.function.Function;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import reactor.core.Disposable;
import reactor.core.publisher.Flux;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import com.vaadin.hilla.AuthenticationUtil;
import com.vaadin.hilla.EndpointInvocationException.EndpointHttpException;
import com.vaadin.hilla.EndpointInvocationException.EndpointNotFoundException;
import com.vaadin.hilla.EndpointInvoker;
import com.vaadin.hilla.EndpointSubscription;
import com.vaadin.hilla.exception.EndpointException;
import com.vaadin.hilla.push.messages.fromclient.AbstractServerMessage;
import com.vaadin.hilla.push.messages.fromclient.SubscribeMessage;
import com.vaadin.hilla.push.messages.fromclient.UnsubscribeMessage;
import com.vaadin.hilla.push.messages.toclient.AbstractClientMessage;
import com.vaadin.hilla.push.messages.toclient.ClientMessageComplete;
import com.vaadin.hilla.push.messages.toclient.ClientMessageError;
import com.vaadin.hilla.push.messages.toclient.ClientMessageUpdate;

/**
 * Handles incoming requests from the client and connects them to fluxes
 * returned from endpoints.
 */
@Service
public class PushMessageHandler {

    static class SubscriptionInfo {
        private final Disposable fluxSubscriptionDisposable;

        private SubscriptionInfo(Disposable fluxSubscriptionDisposable,
                Runnable unsubscribeHandler) {
            this.fluxSubscriptionDisposable = fluxSubscriptionDisposable;
            this.unsubscribeHandler = unsubscribeHandler;
        }

        private final Runnable unsubscribeHandler;

        private Disposable getFluxSubscriptionDisposable() {
            return fluxSubscriptionDisposable;
        }

        private Runnable getUnsubscribeHandler() {
            return unsubscribeHandler;
        }
    }

    private final EndpointInvoker endpointInvoker;

    /*
     * Maps from connection id to subscription id inside that connection to the
     * actual objects so that we can clean up everything related to a connection
     * id on disconnect
     */
    ConcurrentHashMap<String, ConcurrentHashMap<String, SubscriptionInfo>> fluxSubscriptionInfos = new ConcurrentHashMap<>();

    @Autowired
    private ServletContext servletContext;

    /**
     * Creates the instance.
     *
     * @param endpointInvoker
     *            the endpoint invoker
     */
    public PushMessageHandler(EndpointInvoker endpointInvoker) {
        this.endpointInvoker = endpointInvoker;
    }

    /**
     * Handles the message.
     *
     * @param connectionId
     *            an id uniquely identifying the underlying (shared) connection
     * @param message
     *            the message from the client
     * @param sender
     *            a method that sends a message back to the client
     */
    public void handleMessage(String connectionId,
            AbstractServerMessage message,
            Consumer<AbstractClientMessage> sender) {
        if (message instanceof SubscribeMessage) {
            handleBrowserSubscribe(connectionId, (SubscribeMessage) message,
                    sender);
        } else if (message instanceof UnsubscribeMessage) {
            handleBrowserUnsubscribe(connectionId,
                    (UnsubscribeMessage) message);
        } else {
            throw new IllegalArgumentException(
                    "Unknown message type: " + message.getClass().getName());
        }
    }

    private void handleBrowserSubscribe(String connectionId,
            SubscribeMessage message, Consumer<AbstractClientMessage> sender) {
        String fluxId = message.getId();

        if (fluxSubscriptionInfos.get(connectionId).containsKey(fluxId)) {
            String msg = "A subscription for flux id " + fluxId
                    + " already exists";
            getLogger().error(msg);
            // This should not send a response with the flux id back as it will
            // then abort the real flux id
            return;
        }

        Class<?> returnType = endpointInvoker.getReturnType(
                message.getEndpointName(), message.getMethodName());
        if (returnType != Flux.class
                && returnType != EndpointSubscription.class) {
            sender.accept(new ClientMessageError(fluxId, "Method "
                    + message.getEndpointName() + "/" + message.getMethodName()
                    + " is not a Flux nor EndpointSubscription method"));
            return;
        }

        ArrayNode paramsArray = message.getParams();
        ObjectNode paramsObject = paramsArray.objectNode();
        for (int i = 0; i < paramsArray.size(); i++) {
            paramsObject.set(i + "", paramsArray.get(i));
        }

        Principal principal = AuthenticationUtil
                .getSecurityHolderAuthentication();
        Function<String, Boolean> isInRole = AuthenticationUtil
                .getSecurityHolderRoleChecker();

        try {
            Object returnValue = endpointInvoker.invoke(
                    message.getEndpointName(), message.getMethodName(),
                    paramsObject, principal, isInRole);

            Flux<?> flux;
            Runnable unsubscribeHandler = null;
            if (returnValue instanceof EndpointSubscription) {
                EndpointSubscription<?> endpointSubscription = (EndpointSubscription<?>) returnValue;
                flux = endpointSubscription.getFlux();
                unsubscribeHandler = endpointSubscription.getOnUnsubscribe();
            } else {
                flux = (Flux<?>) returnValue;
            }

            CompletableFuture<Void> waitForSubscriptionData = new CompletableFuture<>();
            Disposable endpointFluxSubscriber = flux.subscribe(item -> {
                send(sender, new ClientMessageUpdate(fluxId, item));
            }, error -> {
                // An exception was thrown from the Flux

                // Ensure that the subscription data has been stored before it
                // is used
                waitForSubscriptionData.whenComplete((a, b) -> {
                    disposeSubscriptionInfo(connectionId, fluxId, false);
                    send(sender, new ClientMessageError(fluxId,
                            "Exception in Flux"));
                    getLogger().error("Exception in Flux", error);
                });
            }, () -> {
                // Flux completed

                // Ensure that the subscription data has been stored before it
                // is used
                waitForSubscriptionData.whenComplete((a, b) -> {
                    disposeSubscriptionInfo(connectionId, fluxId, false);
                    send(sender, new ClientMessageComplete(fluxId));
                });
            });

            fluxSubscriptionInfos.get(connectionId).put(fluxId,
                    new SubscriptionInfo(endpointFluxSubscriber,
                            unsubscribeHandler));
            waitForSubscriptionData.complete(null);

            waitForSubscriptionData.complete(null);
        } catch (EndpointNotFoundException e) {
            sender.accept(new ClientMessageError(fluxId, "No such endpoint"));
            return;
        } catch (EndpointHttpException e) {
            sender.accept(new ClientMessageError(fluxId, e.getMessage()));
            return;
        } catch (EndpointException e) {
            // E.g. parameter validation failures or exceptions thrown by the
            // endpoint method itself; without this they would propagate to
            // Atmosphere and the subscription would never end on the client
            sender.accept(new ClientMessageError(fluxId, e.getMessage()));
            return;
        } catch (RuntimeException e) {
            // E.g. a @Nullable method returning null; without this the
            // exception would propagate to Atmosphere and the subscription
            // would never end on the client. The details are only logged, as
            // for exceptions in the Flux.
            sender.accept(
                    new ClientMessageError(fluxId, "Exception in endpoint"));
            getLogger().error("Exception in endpoint", e);
            return;
        }

    }

    private void send(Consumer<AbstractClientMessage> sender,
            AbstractClientMessage message) {
        sender.accept(message);

    }

    /**
     * Called when the browser establishes a new connection.
     *
     * Only ever called once for the same connectionId parameter.
     *
     * @param connectionId
     *            the id of the connection
     */
    public void handleBrowserConnect(String connectionId) {
        fluxSubscriptionInfos.put(connectionId, new ConcurrentHashMap<>());
    }

    /**
     * Called when the browser establishes a new connection.
     *
     * Only ever called once for the same connectionId parameter.
     *
     * @param connectionId
     *            the id of the connection
     */
    public void handleBrowserReconnect(String connectionId) {
        fluxSubscriptionInfos.putIfAbsent(connectionId,
                new ConcurrentHashMap<>());
    }

    /**
     * Called when the browser connection has been lost.
     *
     * Only ever called once for the same connectionId parameter. The same
     * connectionId parameter will never be used after this call.
     *
     * @param connectionId
     *            the id of the connection
     */
    public void handleBrowserDisconnect(String connectionId) {
        disposeConnectionInfo(connectionId, true);
    }

    private void handleBrowserUnsubscribe(String connectionId,
            UnsubscribeMessage message) {
        String fluxId = message.getId();
        disposeSubscriptionInfo(connectionId, fluxId, true);
    }

    /**
     * Removes all stored data related to the given connection. Disposes any
     * active subscriptions.
     *
     * @param connectionId
     *            the connection id
     * @param invokeUnsubscribeListener
     *            true to invoke any unsubscribe listeners, false to ignore them
     */
    private void disposeConnectionInfo(String connectionId,
            boolean invokeUnsubscribeListener) {
        ConcurrentHashMap<String, SubscriptionInfo> fluxMap = fluxSubscriptionInfos
                .remove(connectionId);
        if (fluxMap != null) {
            fluxMap.forEach((cid, subscriptionInfo) -> {
                dispose(subscriptionInfo, invokeUnsubscribeListener);
            });
        }
    }

    /**
     * Removes all stored data related to the given subscription in the given
     * connection.
     *
     * @param connectionId
     *            the connection id
     * @param subscriptionId
     *            the subscription id
     * @param invokeUnsubscribeListener
     *            true to invoke any unsubscribe listeners, false to ignore them
     */
    private void disposeSubscriptionInfo(String connectionId,
            String subscriptionId, boolean invokeUnsubscribeListener) {
        ConcurrentHashMap<String, SubscriptionInfo> fluxMap = fluxSubscriptionInfos
                .get(connectionId);
        if (fluxMap != null) {
            SubscriptionInfo subscriptionInfo = fluxMap.remove(subscriptionId);
            if (subscriptionInfo != null) {
                dispose(subscriptionInfo, invokeUnsubscribeListener);
            }
        }
    }

    private void dispose(SubscriptionInfo subscriptionInfo,
            boolean invokeUnsubscribeListener) {
        subscriptionInfo.getFluxSubscriptionDisposable().dispose();
        if (invokeUnsubscribeListener) {
            Runnable unsubscribeHandler = subscriptionInfo
                    .getUnsubscribeHandler();
            if (unsubscribeHandler != null) {
                unsubscribeHandler.run();
            }
        }

    }

    private Logger getLogger() {
        return LoggerFactory.getLogger(getClass());
    }

}
