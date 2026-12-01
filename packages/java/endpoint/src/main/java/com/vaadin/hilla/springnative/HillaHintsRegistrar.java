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

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.stream.Stream;

import com.fasterxml.jackson.annotation.JsonSubTypes;
import io.github.classgraph.ClassGraph;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.aot.hint.MemberCategory;
import org.springframework.aot.hint.RuntimeHints;
import org.springframework.aot.hint.RuntimeHintsRegistrar;
import org.springframework.aot.hint.TypeReference;
import org.springframework.util.ClassUtils;

import com.vaadin.flow.router.MenuData;
import com.vaadin.flow.server.menu.AvailableViewInfo;
import com.vaadin.hilla.engine.EngineAutoConfiguration;
import com.vaadin.hilla.engine.ParserProcessor;
import com.vaadin.hilla.generator.model.EndpointModel;
import com.vaadin.hilla.generator.model.EntityModel;
import com.vaadin.hilla.generator.model.Generation;
import com.vaadin.hilla.push.PushEndpoint;
import com.vaadin.hilla.push.messages.fromclient.AbstractServerMessage;
import com.vaadin.hilla.push.messages.toclient.AbstractClientMessage;

/**
 * Registers runtime hints for Spring 3 native support for Hilla.
 */
public class HillaHintsRegistrar implements RuntimeHintsRegistrar {

    private Logger logger = LoggerFactory.getLogger(getClass());

    @Override
    public void registerHints(RuntimeHints hints, ClassLoader classLoader) {
        try {
            registerEndpointTypes(hints, classLoader);
        } catch (RuntimeException | LinkageError e) {
            // The rest of the hints are worth registering even where the
            // classes of the endpoints cannot be walked, whether the parser
            // refuses one or the classpath an image is built from lacks one
            logger.error("Unable to register the types of the endpoints", e);
        }

        hints.resources().registerPattern("file-routes.json");
        hints.reflection().registerType(MenuData.class,
                MemberCategory.values());
        hints.reflection().registerType(AvailableViewInfo.class,
                MemberCategory.values());

        hints.reflection().registerType(PushEndpoint.class,
                MemberCategory.values());

        List<Class<?>> pushMessageTypes = new ArrayList<>();
        pushMessageTypes.addAll(getMessageTypes(AbstractServerMessage.class));
        pushMessageTypes.addAll(getMessageTypes(AbstractClientMessage.class));
        for (Class<?> cls : pushMessageTypes) {
            hints.reflection().registerType(cls, MemberCategory.values());
        }
    }

    /**
     * Registers the classes the browser reaches: the browser callable ones and
     * the types their methods send and take, which are what the values are
     * serialized from and into at runtime.
     *
     * <p>
     * They are found by walking the classes the way the generator does, which
     * is what says which types an endpoint exposes.
     */
    private void registerEndpointTypes(RuntimeHints hints,
            ClassLoader classLoader) {
        var configuration = new EngineAutoConfiguration.Builder()
                .withDefaultAnnotations().build();

        // Spring passes no loader where the default one is meant
        var loader = classLoader != null ? classLoader
                : ClassUtils.getDefaultClassLoader();

        registerEndpointTypes(hints, configuration,
                browserCallables(loader, configuration));
    }

    /**
     * Registers the types the given browser callable classes expose, which is
     * what walking them says.
     */
    void registerEndpointTypes(RuntimeHints hints,
            EngineAutoConfiguration configuration,
            List<Class<?>> browserCallables) {
        if (browserCallables.isEmpty()) {
            // An application without endpoints is unusual enough to say, and
            // it is also what a scan which found nothing looks like
            logger.warn("No browser callable class to register types for");
            return;
        }

        logger.info("Registering the types of {} browser callable classes",
                browserCallables.size());

        var generation = walk(configuration, browserCallables);

        Stream.concat(
                generation.endpoints().stream().map(EndpointModel::javaClass),
                generation.entities().stream().map(EntityModel::javaClass))
                .distinct().forEach(type -> hints.reflection().registerType(
                        TypeReference.of(type), MemberCategory.values()));
    }

    /**
     * What the walk finds about the browser callable classes, which is what it
     * finds about each of them on its own where the classpath holds one the
     * parser refuses: such a class says nothing about the others, and the types
     * of the rest are worth registering all the same.
     */
    private Generation walk(EngineAutoConfiguration configuration,
            List<Class<?>> browserCallables) {
        try {
            return new ParserProcessor(configuration).parse(browserCallables);
        } catch (RuntimeException | LinkageError e) {
            logger.warn("Unable to walk the browser callable classes together,"
                    + " walking them one by one", e);
        }

        var endpoints = new ArrayList<EndpointModel>();
        var entities = new ArrayList<EntityModel>();

        for (var browserCallable : browserCallables) {
            try {
                var walked = new ParserProcessor(configuration)
                        .parse(List.of(browserCallable));

                endpoints.addAll(walked.endpoints());
                entities.addAll(walked.entities());
            } catch (RuntimeException | LinkageError e) {
                logger.error("Unable to walk {}", browserCallable.getName(), e);
            }
        }

        // A union is registered through the entities it unites
        return new Generation(endpoints, entities, List.of());
    }

    /**
     * The browser callable classes of the application, which are the ones
     * annotated as such on the classpath being built.
     *
     * <p>
     * They are looked for here rather than through the finder of the
     * configuration, which neither of the finders it offers can do while a
     * native image is being built: one asks the running application, which
     * there is none of, and the other starts a build of its own, which this is
     * already part of. An application which finds its endpoints its own way
     * therefore has to say so in a hint of its own as well.
     */
    List<Class<?>> browserCallables(ClassLoader classLoader,
            EngineAutoConfiguration configuration) {
        // The classes of the application are the ones the loader given here
        // has, which are not necessarily the ones the process was started with
        // An endpoint need not be public, while a scan only sees the public
        // classes unless told otherwise
        try (var scan = new ClassGraph().enableClassLoaders(classLoader)
                .enableAnnotationInfo().enableClassInfo()
                .ignoreClassVisibility().scan()) {
            return configuration.getEndpointAnnotations().stream()
                    .map(Class::getName).map(scan::getClassesWithAnnotation)
                    .flatMap(classes -> classes.getNames().stream()).distinct()
                    .<Class<?>> map(name -> load(name, classLoader)).toList();
        }
    }

    private static Class<?> load(String className, ClassLoader classLoader) {
        // Loaded by the loader that was scanned, without initializing the
        // class, as the scan itself does not run any code of the application
        try {
            return Class.forName(className, false, classLoader);
        } catch (ClassNotFoundException e) {
            throw new IllegalStateException(
                    "Unable to load the class " + className, e);
        }
    }

    private Collection<Class<?>> getMessageTypes(Class<?> cls) {
        List<Class<?>> classes = new ArrayList<>();
        classes.add(cls);
        JsonSubTypes subTypes = cls.getAnnotation(JsonSubTypes.class);
        for (JsonSubTypes.Type t : subTypes.value()) {
            classes.add(t.value());
        }
        return classes;
    }

}
