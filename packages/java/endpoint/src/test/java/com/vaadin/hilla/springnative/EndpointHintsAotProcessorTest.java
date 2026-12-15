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

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.aot.generate.GenerationContext;
import org.springframework.aot.hint.RuntimeHints;
import org.springframework.beans.factory.aot.AotServices;
import org.springframework.beans.factory.aot.BeanFactoryInitializationAotProcessor;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.beans.factory.support.RootBeanDefinition;

import com.vaadin.hilla.BrowserCallable;
import com.vaadin.hilla.endpoints.IterableEndpoint;
import com.vaadin.hilla.endpoints.PersonEndpoint;

/**
 * Verifies that a native image is told about the classes the browser reaches,
 * which are found by walking the browser callable beans.
 */
public class EndpointHintsAotProcessorTest {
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

    public static class Hinted {
        private String name;

        public String getName() {
            return name;
        }
    }

    public static class NotAnEndpoint {
    }

    @Test
    public void should_RegisterTheBrowserCallableBeansAndTheTypesTheyExpose() {
        var registered = registeredTypes(HintedEndpoint.class,
                PackagePrivateEndpoint.class, NotAnEndpoint.class);

        assertTrue(registered.contains(HintedEndpoint.class.getName()),
                "The browser calls the endpoint: " + registered);
        assertTrue(registered.contains(Hinted.class.getName()),
                "The endpoint sends a value of the type: " + registered);
        assertTrue(registered.contains(PackagePrivateEndpoint.class.getName()),
                "The browser calls an endpoint which is not public as well: "
                        + registered);
        assertFalse(registered.contains(NotAnEndpoint.class.getName()),
                "A bean the browser does not call is left out: " + registered);
        assertFalse(registered.contains(IterableEndpoint.class.getName()),
                "An endpoint class which is not a bean is not served, and is"
                        + " left out: " + registered);
    }

    @Test
    public void should_RegisterTheRestWhenAClassCannotBeWalked() {
        // The parser refuses the person endpoint
        var registered = registeredTypes(PersonEndpoint.class,
                HintedEndpoint.class);

        assertTrue(registered.contains(HintedEndpoint.class.getName()),
                "A class the parser refuses says nothing about the endpoints"
                        + " it can walk: " + registered);
        assertTrue(registered.contains(Hinted.class.getName()),
                "The types those endpoints send are registered as well: "
                        + registered);
        assertTrue(registered.contains(PersonEndpoint.class.getName()),
                "An endpoint the parser refuses is still registered itself: "
                        + registered);
    }

    @Test
    public void should_ContributeNothingWithoutABrowserCallableBean() {
        assertNull(
                new EndpointHintsAotProcessor()
                        .processAheadOfTime(beanFactory(NotAnEndpoint.class)),
                "There is nothing the browser reaches");
    }

    @Test
    public void should_BeRunBySpringAot() {
        var processors = AotServices.factories(getClass().getClassLoader())
                .load(BeanFactoryInitializationAotProcessor.class).asList();

        assertTrue(
                processors.stream()
                        .anyMatch(EndpointHintsAotProcessor.class::isInstance),
                "Spring runs the processor when it builds the image: "
                        + processors);
    }

    private static List<String> registeredTypes(Class<?>... beanClasses) {
        var hints = new RuntimeHints();
        var generationContext = mock(GenerationContext.class);
        when(generationContext.getRuntimeHints()).thenReturn(hints);

        new EndpointHintsAotProcessor()
                .processAheadOfTime(beanFactory(beanClasses))
                .applyTo(generationContext, null);

        return hints.reflection().typeHints()
                .map(hint -> hint.getType().getName()).toList();
    }

    private static DefaultListableBeanFactory beanFactory(
            Class<?>... beanClasses) {
        var beanFactory = new DefaultListableBeanFactory();
        for (var beanClass : beanClasses) {
            beanFactory.registerBeanDefinition(beanClass.getName(),
                    new RootBeanDefinition(beanClass));
        }
        return beanFactory;
    }
}
