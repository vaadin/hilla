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
package com.vaadin.hilla.test.signals.service;

import org.springframework.context.annotation.DependsOn;

import com.vaadin.flow.server.auth.AnonymousAllowed;
import com.vaadin.flow.signals.shared.SharedMapSignal;
import com.vaadin.hilla.BrowserCallable;

@AnonymousAllowed
@BrowserCallable
@DependsOn("signalsConfiguration")
public class MapSignalService {

    private final SharedMapSignal<String> entries = new SharedMapSignal<>(
            String.class);

    public SharedMapSignal<String> entries() {
        return entries;
    }

    /**
     * Puts a value from the server side, which reaches the clients as a command
     * that they never send themselves.
     */
    public void putIfAbsent(String key, String value) {
        entries.putIfAbsent(key, value);
    }
}
