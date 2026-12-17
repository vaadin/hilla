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

import java.util.List;

import org.jspecify.annotations.Nullable;
import org.springframework.context.annotation.DependsOn;

import com.vaadin.flow.server.auth.AnonymousAllowed;
import com.vaadin.flow.signals.shared.SharedValueSignal;
import com.vaadin.hilla.BrowserCallable;

@AnonymousAllowed
@BrowserCallable
@DependsOn("signalsConfiguration")
public class ValueSignalService {

    public record Profile(String name, List<String> tags,
            @Nullable String nickname) {
    }

    private static final Profile INITIAL = new Profile("Initial",
            List.of("initial"), null);

    private final SharedValueSignal<Profile> profile = new SharedValueSignal<>(
            INITIAL);

    public SharedValueSignal<Profile> profile() {
        return profile;
    }

    public Profile fetchProfile() {
        return profile.peek();
    }

    /**
     * Sets the value from the server side, which reaches the clients as a
     * command that they never send themselves.
     */
    public void reset() {
        profile.set(INITIAL);
    }
}
