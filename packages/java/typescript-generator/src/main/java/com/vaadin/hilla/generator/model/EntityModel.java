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
package com.vaadin.hilla.generator.model;

import java.util.List;
import java.util.Objects;
import java.util.Optional;

/**
 * A type which the endpoints refer to and which is generated as a TypeScript
 * declaration of its own, such as the type of a parameter or of a return value.
 *
 * <p>
 * The two kinds are what TypeScript has a different declaration for: a type
 * with properties, which becomes an interface, and an enum, which becomes an
 * enum of the values it is serialized as.
 */
public sealed interface EntityModel {
    /**
     * The fully qualified name of the Java class, which decides both the name
     * and the location of the generated file.
     */
    String javaClass();

    /**
     * A type whose values are objects with properties.
     *
     * @param typeParameters
     *            the names of the type parameters the declaration takes, which
     *            its properties refer to
     * @param superTypes
     *            the types the declaration extends, which hold the properties
     *            this one inherits rather than declares
     * @param discriminator
     *            the property saying which subtype a value is, which is there
     *            for a type belonging to a polymorphic hierarchy
     */
    record Bean(String javaClass, List<String> typeParameters,
            List<TypeModel.EntityRef> superTypes,
            List<PropertyModel> properties,
            Optional<Discriminator> discriminator) implements EntityModel {
        public Bean {
            Objects.requireNonNull(javaClass);
            typeParameters = List.copyOf(typeParameters);
            superTypes = List.copyOf(superTypes);
            properties = List.copyOf(properties);
            Objects.requireNonNull(discriminator);
        }
    }

    /**
     * The property saying which subtype a value is.
     *
     * @param acceptedValues
     *            the values the property can hold, which are the id of the type
     *            itself and the ids of the subtypes below it, so that reading
     *            the property of a value of the base type says which of the
     *            subtypes it is
     */
    record Discriminator(String name, List<String> acceptedValues) {
        public Discriminator {
            Objects.requireNonNull(name);
            acceptedValues = List.copyOf(acceptedValues);
        }
    }

    /**
     * A type whose values are one of a set of constants.
     *
     * @param constants
     *            the constants, in the order the enum declares them
     */
    record Enumeration(String javaClass,
            List<Constant> constants) implements EntityModel {
        public Enumeration {
            Objects.requireNonNull(javaClass);
            constants = List.copyOf(constants);
        }
    }

    /**
     * A constant of an enum.
     *
     * @param name
     *            the name the enum declares it under
     * @param value
     *            the string it is serialized as, or its name when it is not
     *            serialized as a string
     */
    record Constant(String name, String value) {
        public Constant {
            Objects.requireNonNull(name);
            Objects.requireNonNull(value);
        }
    }

    /**
     * What the walk says about an entity beyond the class it is written from
     * and the properties the walk carries below it, which is the target of the
     * node standing for the entity. The declaration is built from it once the
     * walk leaves the node, when the properties are known.
     */
    final class Builder {
        private Discriminator discriminator;
        private List<Constant> constants = List.of();
        private EntityModel declaration;

        /**
         * The property saying which subtype of a polymorphic type a value is,
         * which an entity has where it belongs to such a hierarchy.
         */
        public Optional<Discriminator> getDiscriminator() {
            return Optional.ofNullable(discriminator);
        }

        public void setDiscriminator(Discriminator discriminator) {
            this.discriminator = discriminator;
        }

        /**
         * Sets the constants of an enum, with the value each is serialized as,
         * in the order the enum declares them.
         */
        public void setConstants(List<Constant> constants) {
            this.constants = List.copyOf(constants);
        }

        /**
         * The declaration of an enum, made of its constants.
         */
        public Enumeration enumeration(String javaClass) {
            return new Enumeration(javaClass, constants);
        }

        /**
         * The declaration built once the walk has left the node, which is what
         * the files of the entity are rendered from. There is none for a type
         * the generated TypeScript refers to by name rather than declaring it.
         */
        public Optional<EntityModel> getDeclaration() {
            return Optional.ofNullable(declaration);
        }

        public void setDeclaration(EntityModel declaration) {
            this.declaration = declaration;
        }

        /**
         * The declaration of a type whose values are objects with properties.
         * The discriminator is written as the ids it accepts rather than as the
         * type the class declares it with, so it is left out of the properties:
         * TypeScript would have the name twice.
         */
        public Bean bean(String javaClass, List<String> typeParameters,
                List<TypeModel.EntityRef> superTypes,
                List<PropertyModel> properties) {
            var discriminator = getDiscriminator();

            return new Bean(javaClass, typeParameters, superTypes, properties
                    .stream()
                    .filter(property -> discriminator.map(Discriminator::name)
                            .filter(property.name()::equals).isEmpty())
                    .toList(), discriminator);
        }
    }
}
