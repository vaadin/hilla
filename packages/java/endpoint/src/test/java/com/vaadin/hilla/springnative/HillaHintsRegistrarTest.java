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

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Collectors;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.aot.hint.RuntimeHints;

import com.vaadin.hilla.BrowserCallable;
import com.vaadin.hilla.engine.EngineAutoConfiguration;

/**
 * Verifies that a native image is told about the classes the browser reaches,
 * which are found by walking the browser callable classes rather than by
 * reading what a build wrote about them.
 */
public class HillaHintsRegistrarTest {
    @BrowserCallable
    public static class HintedEndpoint {
        public Hinted get() {
            return null;
        }
    }

    // An endpoint does not have to be public, as long as Spring can make one
    @BrowserCallable
    static class PackagePrivateEndpoint {
        public String get() {
            return null;
        }
    }

    // Initializing it needs a class which only the loader of the tests has
    @BrowserCallable
    public static class IsolatedEndpoint {
        static final Object HINTED = new Hinted();

        public String get() {
            return null;
        }
    }

    public static class Hinted {
        private String name;

        public String getName() {
            return name;
        }
    }

    @Test
    public void should_RegisterTheTypesAnEndpointExposes() {
        var hints = new RuntimeHints();

        new HillaHintsRegistrar().registerEndpointTypes(hints,
                new EngineAutoConfiguration.Builder().withDefaultAnnotations()
                        .build(),
                List.of(HintedEndpoint.class, PackagePrivateEndpoint.class));

        var registered = registeredTypes(hints);

        assertTrue(registered.contains(HintedEndpoint.class.getName()),
                "The browser calls the endpoint: " + registered);
        assertTrue(registered.contains(Hinted.class.getName()),
                "The endpoint sends a value of the type: " + registered);
        assertTrue(registered.contains(PackagePrivateEndpoint.class.getName()),
                "The browser calls an endpoint which is not public as well: "
                        + registered);
    }

    @Test
    public void should_FindTheBrowserCallableClassesTheLoaderHas() {
        var found = new HillaHintsRegistrar().browserCallables(
                getClass().getClassLoader(),
                new EngineAutoConfiguration.Builder().withDefaultAnnotations()
                        .build());

        assertTrue(found.contains(HintedEndpoint.class),
                "The endpoint is annotated as browser callable");
        assertTrue(found.contains(PackagePrivateEndpoint.class),
                "An endpoint which is not public is called all the same");
    }

    @Test
    public void should_LoadTheBrowserCallableClassesFromTheLoaderGiven(
            @TempDir Path classes) throws IOException {
        var classFile = IsolatedEndpoint.class.getName().replace('.', '/')
                + ".class";
        var target = classes.resolve(classFile);
        Files.createDirectories(target.getParent());
        try (InputStream in = getClass().getClassLoader()
                .getResourceAsStream(classFile)) {
            Files.copy(in, target);
        }

        // Without a parent, the loader has the endpoint and nothing else of
        // the application, as the loader of an image being built can
        try (var loader = new URLClassLoader(
                new URL[] { classes.toUri().toURL() }, null)) {
            var found = new HillaHintsRegistrar().browserCallables(loader,
                    new EngineAutoConfiguration.Builder()
                            .withDefaultAnnotations().build());

            assertEquals(List.of(IsolatedEndpoint.class.getName()),
                    found.stream().map(Class::getName).toList(),
                    "Only the loader given is looked into");
            // Initializing the class would have failed on the missing class
            assertSame(loader, found.get(0).getClassLoader(),
                    "The class is loaded from the loader given, without"
                            + " being initialized");
        }
    }

    @Test
    public void should_RegisterNothingWithoutABrowserCallableClass() {
        var hints = new RuntimeHints();

        new HillaHintsRegistrar().registerEndpointTypes(hints,
                new EngineAutoConfiguration.Builder().withDefaultAnnotations()
                        .build(),
                List.of());

        assertTrue(registeredTypes(hints).isEmpty(),
                "There is nothing the browser reaches");
    }

    @Test
    public void should_RegisterTheRestWhenTheClassesCannotBeWalked() {
        var hints = new RuntimeHints();

        // Everything the classpath of the tests holds, which includes classes
        // the parser rejects on purpose
        new HillaHintsRegistrar().registerHints(hints,
                getClass().getClassLoader());

        var registered = registeredTypes(hints);

        assertTrue(registered.contains("com.vaadin.hilla.push.PushEndpoint"),
                "What the browser talks to the server through is registered"
                        + " whether the endpoints can be walked or not");
        assertTrue(registered.contains(HintedEndpoint.class.getName()),
                "A class the parser refuses says nothing about the endpoints"
                        + " it can walk: " + registered);
        assertTrue(registered.contains(Hinted.class.getName()),
                "The types those endpoints send are registered as well: "
                        + registered);
    }

    @Test
    public void should_UseTheDefaultLoaderWhenSpringPassesNone() {
        var hints = new RuntimeHints();

        new HillaHintsRegistrar().registerHints(hints, null);

        var registered = registeredTypes(hints);

        assertTrue(registered.contains(HintedEndpoint.class.getName()),
                "The endpoints of the default loader are registered: "
                        + registered);
    }

    private static List<String> registeredTypes(RuntimeHints hints) {
        return hints.reflection().typeHints()
                .map(hint -> hint.getType().getName())
                .collect(Collectors.toList());
    }
}
