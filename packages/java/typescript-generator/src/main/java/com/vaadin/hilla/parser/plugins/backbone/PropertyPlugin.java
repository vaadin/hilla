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
package com.vaadin.hilla.parser.plugins.backbone;

import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import com.fasterxml.jackson.annotation.JsonAutoDetect;
import com.fasterxml.jackson.annotation.PropertyAccessor;
import org.jspecify.annotations.NonNull;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import tools.jackson.databind.BeanDescription;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.SerializationConfig;
import tools.jackson.databind.introspect.BeanPropertyDefinition;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.util.IgnorePropertiesUtil;

import com.vaadin.hilla.generator.model.EntityModel;
import com.vaadin.hilla.parser.core.AbstractPlugin;
import com.vaadin.hilla.parser.core.Node;
import com.vaadin.hilla.parser.core.NodeDependencies;
import com.vaadin.hilla.parser.core.NodePath;
import com.vaadin.hilla.parser.core.PluginConfiguration;
import com.vaadin.hilla.parser.jackson.JacksonObjectMapperFactory;
import com.vaadin.hilla.parser.plugins.backbone.nodes.EntityNode;
import com.vaadin.hilla.parser.plugins.backbone.nodes.PropertyNode;

public final class PropertyPlugin
        extends AbstractPlugin<BackbonePluginConfiguration> {
    private static final Logger logger = LoggerFactory
            .getLogger(PropertyPlugin.class);

    // Create a mapper with visibility configuration and get its serialization
    // config
    // Disable alphabetical sorting to preserve declaration order
    private static final JsonMapper MAPPER = JsonMapper.builder()
            .changeDefaultVisibility(vc -> vc
                    .withVisibility(PropertyAccessor.SETTER,
                            JsonAutoDetect.Visibility.PUBLIC_ONLY)
                    .withVisibility(PropertyAccessor.GETTER,
                            JsonAutoDetect.Visibility.PUBLIC_ONLY))
            .disable(MapperFeature.SORT_PROPERTIES_ALPHABETICALLY).build();

    // Writes the enum constants. Without a factory of the application's own,
    // it is the mapper the endpoints serialize with by default, so a generated
    // enum holds what the server sends without two mappers having to agree.
    private ObjectMapper mapper = new JacksonObjectMapperFactory.Json().build();
    private SerializationConfig serializationConfig = MAPPER
            .serializationConfig();

    @Override
    public void enter(NodePath<?> nodePath) {
        if (nodePath.getNode() instanceof PropertyNode) {
            var propertyNode = (PropertyNode) nodePath.getNode();
            propertyNode.setTarget(propertyNode.getSource().getName());
        } else if (nodePath.getNode() instanceof EntityNode entityNode
                && entityNode.getSource().isEnum()) {
            entityNode.getTarget()
                    .setConstants(enumConstants(entityNode.getSource()));
        }
    }

    /**
     * What each constant of an enum is serialized as, which is its name unless
     * the enum says otherwise, such as with {@code @JsonProperty} on the
     * constant. A constant written as something else than a string, or one that
     * cannot be written at build time, keeps its name, since the generated enum
     * holds strings.
     */
    private List<EntityModel.Constant> enumConstants(Class<?> cls) {
        Object[] values;
        try {
            values = cls.getEnumConstants();
        } catch (RuntimeException | LinkageError e) {
            // Reading the constants initializes the enum, which may depend on
            // what only exists at runtime; its fields still name them
            logger.warn(
                    "Could not initialize the enum {}; the generated enum "
                            + "uses the names of its constants instead",
                    cls.getName(), e);
            return Arrays.stream(cls.getDeclaredFields())
                    .filter(Field::isEnumConstant).map(Field::getName)
                    .map(name -> new EntityModel.Constant(name, name)).toList();
        }
        var constants = Arrays.stream(values)
                .map(constant -> new EntityModel.Constant(
                        ((Enum<?>) constant).name(), serialize(constant)))
                .toList();
        warnAboutAmbiguousValues(cls, constants);
        return constants;
    }

    private String serialize(Object constant) {
        var name = ((Enum<?>) constant).name();
        try {
            var value = mapper.valueToTree(constant);
            return value.isString() ? value.stringValue() : name;
        } catch (RuntimeException | LinkageError e) {
            // A toString() or serializer may depend on what only exists at
            // runtime, such as a message bundle or a Spring bean
            logger.warn(
                    "Could not serialize the enum constant {}.{}; the generated "
                            + "enum uses its name instead",
                    constant.getClass().getName(), name, e);
            return name;
        }
    }

    /**
     * Warns about values a client cannot tell apart: two constants sent as the
     * same value, and a value that is another constant's name, which a filter
     * resolves to that other constant.
     */
    private static void warnAboutAmbiguousValues(Class<?> cls,
            List<EntityModel.Constant> constants) {
        var byValue = new HashMap<String, String>();
        var names = constants.stream().map(EntityModel.Constant::name)
                .collect(Collectors.toSet());
        for (var constant : constants) {
            var other = byValue.putIfAbsent(constant.value(), constant.name());
            if (other != null) {
                logger.warn(
                        "The enum constants {} and {} of {} are both "
                                + "serialized as '{}', so a client cannot "
                                + "tell them apart",
                        other, constant.name(), cls.getName(),
                        constant.value());
            }
            if (!constant.value().equals(constant.name())
                    && names.contains(constant.value())) {
                logger.warn(
                        "The enum constant {} of {} is serialized as '{}', "
                                + "which is the name of another constant",
                        constant.name(), cls.getName(), constant.value());
            }
        }
    }

    @NonNull
    @Override
    public NodeDependencies scan(@NonNull NodeDependencies nodeDependencies) {
        if (!(nodeDependencies.getNode() instanceof EntityNode)) {
            return nodeDependencies;
        }

        var node = nodeDependencies.getNode();
        var cls = (Class<?>) node.getSource();

        if (cls.isEnum()) {
            return nodeDependencies;
        }

        var properties = collectProperties(cls)
                .<Node<?, ?>> map(property -> property);

        return nodeDependencies.appendChildNodes(properties);
    }

    @Override
    public void setConfiguration(PluginConfiguration configuration) {
        super.setConfiguration(configuration);

        var factory = loadJacksonObjectMapperFactory();

        if (factory != null) {
            var mapper = factory.build();
            // Disable alphabetical sorting to preserve declaration order
            ObjectMapper jsonMapper = mapper.rebuild()
                    .disable(MapperFeature.SORT_PROPERTIES_ALPHABETICALLY)
                    .build();
            this.mapper = jsonMapper;
            this.serializationConfig = jsonMapper.serializationConfig();
        }
    }

    private Stream<PropertyNode> collectProperties(@NonNull Class<?> cls) {
        // In Jackson 3, use classIntrospectorInstance to get introspector
        var javaType = serializationConfig
                .constructType(Objects.requireNonNull(cls));
        var introspector = serializationConfig.classIntrospectorInstance();
        var annotatedClass = introspector.introspectClassAnnotations(javaType);
        var description = introspector.introspectForSerialization(javaType,
                annotatedClass);

        var processor = new PropertyProcessor(description);
        return processor.stream();
    }

    private JacksonObjectMapperFactory loadJacksonObjectMapperFactory() {
        var config = getConfiguration();

        if (config != null
                && config.getObjectMapperFactoryClassName() != null) {
            Class<?> cls;

            try {
                cls = Class.forName(config.getObjectMapperFactoryClassName());
            } catch (ClassNotFoundException e) {
                throw new BackbonePluginException(
                        "ObjectMapper factory class is not found", e);
            }

            if (!JacksonObjectMapperFactory.class.isAssignableFrom(cls)) {
                throw new BackbonePluginException(String.format(
                        "Class %s does not implement JacksonObjectMapperFactory interface",
                        cls.getName()));
            }

            try {
                return (JacksonObjectMapperFactory) cls.getDeclaredConstructor()
                        .newInstance();
            } catch (InstantiationException | IllegalAccessException
                    | InvocationTargetException | NoSuchMethodException e) {
                throw new BackbonePluginException(
                        "Cannot instantiate ObjectMapper factory", e);
            }
        }

        return null;
    }

    /**
     * The class for processing each BeanDescription. The class' algorithm is
     * adopted from the Jackson's BeanSerializerFactory class (v2.15).
     */
    private class PropertyProcessor {
        private final BeanDescription description;

        PropertyProcessor(BeanDescription description) {
            this.description = description;
        }

        public Stream<PropertyNode> stream() {
            var properties = inStableOrder(description.findProperties())
                    .map(PropertyNode::of);
            properties = filterPrivateProperties(properties);
            properties = filterSuperClassProperties(properties);
            properties = filterPropertiesWithIgnoredTypes(properties);

            // Remove ones without matching mutator (if it is configured).
            if (serializationConfig
                    .isEnabled(MapperFeature.REQUIRE_SETTERS_FOR_GETTERS)) {
                properties = filterSetterlessGetters(properties);
            }

            return filterIgnoredProperties(properties);
        }

        /**
         * The properties in the order Jackson finds them, except for those it
         * has nothing to order by: without a field of that name in the class
         * (other than a transient one Jackson does not name), a constructor
         * parameter, an index or a place in the {@code @JsonPropertyOrder} of
         * the class, a property comes after the others in the order the JVM
         * lists the methods of the class in. That order is not the one they are
         * declared in, and changes from one run to another, so such properties
         * are put in the order of their names instead: what is generated from
         * the same classes is then the same every time. A class ordering all of
         * its properties by name is left as Jackson orders it.
         */
        private Stream<BeanPropertyDefinition> inStableOrder(
                List<BeanPropertyDefinition> properties) {
            var introspector = serializationConfig.getAnnotationIntrospector();
            var annotatedClass = description.getClassInfo();

            if (Boolean.TRUE
                    .equals(introspector.findSerializationSortAlphabetically(
                            serializationConfig, annotatedClass))) {
                return properties.stream();
            }

            // Jackson places a property by its field even when it leaves the
            // field out of the property, e.g. a private one whose getter is
            // ignored, so the field the class declares is what counts. A
            // transient field without a name of its own places nothing.
            var fields = new HashSet<String>();
            annotatedClass.fields().forEach(field -> {
                if (!field.isTransient()
                        || introspector.findNameForSerialization(
                                serializationConfig, field) != null) {
                    fields.add(field.getName());
                }
            });
            var named = Optional
                    .ofNullable(introspector.findSerializationPropertyOrder(
                            serializationConfig, annotatedClass))
                    .map(names -> Set.copyOf(List.of(names)))
                    .orElseGet(Set::of);
            // The order may name a property by its Java name as well as by
            // the name it is serialized under, which Jackson accepts both of
            Predicate<BeanPropertyDefinition> ordered = property -> fields
                    .contains(property.getInternalName())
                    || property.hasConstructorParameter()
                    || property.getMetadata().hasIndex()
                    || named.contains(property.getName())
                    || named.contains(property.getInternalName());

            return Stream.concat(properties.stream().filter(ordered),
                    properties.stream().filter(ordered.negate())
                            .sorted(Comparator.comparing(
                                    BeanPropertyDefinition::getName)));
        }

        /**
         * @see <a href=
         *      "https://github.com/FasterXML/jackson-databind/blob/2.15/src/main/java/com/fasterxml/jackson/databind/ser/BeanSerializerFactory.java#L652">BeanSerializerFactory#filterBeanProperties</a>
         */
        private Stream<PropertyNode> filterIgnoredProperties(
                Stream<PropertyNode> properties) {
            var ignored = findIgnored();
            var included = findIncluded();

            if (included != null || (ignored != null && !ignored.isEmpty())) {
                properties = properties.filter(property -> !IgnorePropertiesUtil
                        .shouldIgnore(property.getSource().getName(), ignored,
                                included));
            }

            return properties;
        }

        /**
         * @see <a href=
         *      "https://github.com/FasterXML/jackson-databind/blob/2.15/src/main/java/com/fasterxml/jackson/databind/ser/BeanSerializerFactory.java#L759">BeanSerializerFactory#removeIgnorableTypes</a>
         */
        private Stream<PropertyNode> filterPropertiesWithIgnoredTypes(
                Stream<PropertyNode> properties) {
            var ignores = new HashMap<Class<?>, Boolean>();
            var introspector = serializationConfig.getAnnotationIntrospector();

            return properties.filter(property -> {
                var type = property.getSource().getPrimaryType().getRawClass();
                var result = ignores.get(type);

                if (result == null) {
                    result = serializationConfig.getConfigOverride(type)
                            .getIsIgnoredType();

                    if (result == null) {
                        // In Jackson 3, use classIntrospectorInstance to get
                        // introspector
                        var javaType = serializationConfig.constructType(type);
                        var classIntrospector = serializationConfig
                                .classIntrospectorInstance();
                        var annotatedClass = classIntrospector
                                .introspectClassAnnotations(javaType);
                        var classDesc = classIntrospector
                                .introspectForSerialization(javaType,
                                        annotatedClass);
                        var classInfo = classDesc.getClassInfo();
                        result = introspector.isIgnorableType(
                                serializationConfig, classInfo);

                        if (result == null) {
                            result = Boolean.FALSE;
                        }
                    }
                    ignores.put(type, result);
                }

                return !result;
            });
        }

        /**
         * @see <a href=
         *      "https://github.com/FasterXML/jackson-databind/blob/2.15/src/main/java/com/fasterxml/jackson/databind/ser/BeanSerializerFactory.java#L802">BeanSerializerFactory#removeSetterlessGetters</a>
         */
        private Stream<PropertyNode> filterSetterlessGetters(
                Stream<PropertyNode> properties) {
            // one caveat: only remove implicit properties;
            // explicitly annotated ones should remain
            return properties
                    .filter(property -> property.getSource().couldDeserialize()
                            || property.getSource().isExplicitlyIncluded());
        }

        private Stream<PropertyNode> filterPrivateProperties(
                Stream<PropertyNode> properties) {
            return properties.filter(
                    property -> !property.getAssociatedTypes().isEmpty());
        }

        private Stream<PropertyNode> filterSuperClassProperties(
                Stream<PropertyNode> properties) {
            return properties.filter(property -> property.getPrimaryMember()
                    .getDeclaringClass().equals(description.getBeanClass()));
        }

        private Set<String> findIgnored() {
            var ignored = serializationConfig.getDefaultPropertyIgnorals(
                    description.getBeanClass(), description.getClassInfo());
            return ignored == null ? null
                    : ignored.findIgnoredForSerialization();
        }

        private Set<String> findIncluded() {
            var included = serializationConfig.getDefaultPropertyInclusions(
                    description.getBeanClass(), description.getClassInfo());
            return included == null ? null : included.getIncluded();
        }
    }
}
