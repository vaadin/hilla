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
package com.vaadin.hilla.springnative;

import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;
import org.springframework.aot.hint.RuntimeHints;

/**
 * Verifies the hints a native image needs whatever endpoints an application
 * has.
 */
public class HillaHintsRegistrarTest {

    @Test
    public void should_RegisterWhatTheBrowserTalksToTheServerThrough() {
        var hints = new RuntimeHints();

        new HillaHintsRegistrar().registerHints(hints,
                getClass().getClassLoader());

        var registered = hints.reflection().typeHints()
                .map(hint -> hint.getType().getName()).toList();

        assertTrue(registered.contains("com.vaadin.hilla.push.PushEndpoint"),
                "What the browser talks to the server through is registered: "
                        + registered);
    }
}
