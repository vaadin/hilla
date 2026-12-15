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
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.stream.Stream;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.aot.hint.MemberCategory;
import org.springframework.aot.hint.RuntimeHints;
import org.springframework.aot.hint.TypeReference;
import org.springframework.beans.factory.aot.BeanFactoryInitializationAotContribution;
import org.springframework.beans.factory.aot.BeanFactoryInitializationAotProcessor;
import org.springframework.beans.factory.config.ConfigurableListableBeanFactory;
import org.springframework.util.ClassUtils;

import com.vaadin.hilla.engine.EngineAutoConfiguration;
import com.vaadin.hilla.engine.ParserProcessor;
import com.vaadin.hilla.generator.model.EndpointModel;
import com.vaadin.hilla.generator.model.EntityModel;
import com.vaadin.hilla.generator.model.Generation;

/**
 * Registers the runtime hints of a native image for the classes the browser
 * reaches: the browser callable beans and the types their methods send and
 * take, which are what the values are serialized from and into at runtime.
 *
 * <p>
 * The browser callable classes are the beans annotated as such, which are the
 * ones the application serves. The types they expose are found by walking the
 * classes the way the generator does.
 */
class EndpointHintsAotProcessor
        implements BeanFactoryInitializationAotProcessor {

    private final Logger logger = LoggerFactory.getLogger(getClass());

    @Override
    public BeanFactoryInitializationAotContribution processAheadOfTime(
            ConfigurableListableBeanFactory beanFactory) {
        var configuration = new EngineAutoConfiguration.Builder()
                .withDefaultAnnotations().build();
        var browserCallables = configuration.getEndpointAnnotations().stream()
                .map(beanFactory::getBeanNamesForAnnotation)
                .flatMap(Arrays::stream).map(beanFactory::getType)
                .filter(Objects::nonNull)
                .<Class<?>> map(ClassUtils::getUserClass).distinct()
                .sorted(Comparator.comparing(Class::getName)).toList();

        if (browserCallables.isEmpty()) {
            // An application without endpoints is unusual enough to say
            logger.warn("No browser callable class to register types for");
            return null;
        }

        return (generationContext, code) -> registerEndpointTypes(
                generationContext.getRuntimeHints(), configuration,
                browserCallables);
    }

    /**
     * Registers the given browser callable classes and the types they expose,
     * which is what walking them says.
     */
    void registerEndpointTypes(RuntimeHints hints,
            EngineAutoConfiguration configuration,
            List<Class<?>> browserCallables) {
        logger.info("Registering the types of {} browser callable classes",
                browserCallables.size());

        var generation = walk(configuration, browserCallables);

        Stream.concat(browserCallables.stream().map(Class::getName),
                Stream.concat(
                        generation.endpoints().stream()
                                .map(EndpointModel::javaClass),
                        generation.entities().stream()
                                .map(EntityModel::javaClass)))
                .distinct().forEach(type -> hints.reflection().registerType(
                        TypeReference.of(type), MemberCategory.values()));
    }

    /**
     * What the walk finds about the browser callable classes, which is what it
     * finds about each of them on its own where one of them is a class the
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
}
