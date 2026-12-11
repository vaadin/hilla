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
package com.vaadin.hilla.crud;

import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Path;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.UUID;

import org.springframework.data.jpa.domain.Specification;
import tools.jackson.databind.ObjectMapper;

import com.vaadin.hilla.crud.filter.PropertyStringFilter;
import com.vaadin.hilla.parser.jackson.JacksonObjectMapperFactory;

public class PropertyStringFilterSpecification<T> implements Specification<T> {

    private final PropertyStringFilter filter;

    public PropertyStringFilterSpecification(PropertyStringFilter filter) {
        this.filter = filter;
    }

    @Override
    public Predicate toPredicate(Root<T> root, CriteriaQuery<?> query,
            CriteriaBuilder criteriaBuilder) {
        String value = filter.getFilterValue();
        Class<?> javaType = getJavaType(filter.getPropertyId(), root);
        Path<String> propertyPath = getPath(filter.getPropertyId(), root);
        if (javaType == String.class) {
            Expression<String> expr = criteriaBuilder.lower(propertyPath);
            switch (filter.getMatcher()) {
            case EQUALS:
                return criteriaBuilder.equal(expr, value.toLowerCase());
            case CONTAINS:
                return criteriaBuilder.like(expr,
                        "%" + value.toLowerCase() + "%");
            case GREATER_THAN:
                throw new IllegalArgumentException(
                        "A string cannot be filtered using greater than");
            case LESS_THAN:
                throw new IllegalArgumentException(
                        "A string cannot be filtered using less than");
            default:
                break;
            }
        } else if (javaType == UUID.class) {
            switch (this.filter.getMatcher()) {
            case EQUALS -> {
                return criteriaBuilder.equal(propertyPath,
                        UUID.fromString(value));
            }
            case CONTAINS -> throw new IllegalArgumentException(
                    "A UUID cannot be filtered using contains");
            case GREATER_THAN -> throw new IllegalArgumentException(
                    "A UUID cannot be filtered using greater than");
            case LESS_THAN -> throw new IllegalArgumentException(
                    "A UUID cannot be filtered using less than");
            }

        } else if (isNumber(javaType)) {
            switch (filter.getMatcher()) {
            case EQUALS:
                return criteriaBuilder.equal(propertyPath, value);
            case CONTAINS:
                throw new IllegalArgumentException(
                        "A number cannot be filtered using contains");
            case GREATER_THAN:
                return criteriaBuilder.greaterThan(propertyPath, value);
            case LESS_THAN:
                return criteriaBuilder.lessThan(propertyPath, value);
            default:
                break;
            }
        } else if (isBoolean(javaType)) {
            Boolean booleanValue = Boolean.valueOf(value);
            switch (filter.getMatcher()) {
            case EQUALS:
                return criteriaBuilder.equal(propertyPath, booleanValue);
            case CONTAINS:
                throw new IllegalArgumentException(
                        "A boolean cannot be filtered using contains");
            case GREATER_THAN:
                throw new IllegalArgumentException(
                        "A boolean cannot be filtered using greater than");
            case LESS_THAN:
                throw new IllegalArgumentException(
                        "A boolean cannot be filtered using less than");
            default:
                break;
            }
        } else if (isLocalDate(javaType)) {
            var path = root.<LocalDate> get(filter.getPropertyId());
            var dateValue = LocalDate.parse(value);
            switch (filter.getMatcher()) {
            case EQUALS:
                return criteriaBuilder.equal(path, dateValue);
            case CONTAINS:
                throw new IllegalArgumentException(
                        "A date cannot be filtered using contains");
            case GREATER_THAN:
                return criteriaBuilder.greaterThan(path, dateValue);
            case LESS_THAN:
                return criteriaBuilder.lessThan(path, dateValue);
            default:
                break;
            }
        } else if (isLocalTime(javaType)) {
            var path = root.<LocalTime> get(filter.getPropertyId());
            var timeValue = LocalTime.parse(value);
            switch (filter.getMatcher()) {
            case EQUALS:
                return criteriaBuilder.equal(path, timeValue);
            case CONTAINS:
                throw new IllegalArgumentException(
                        "A time cannot be filtered using contains");
            case GREATER_THAN:
                return criteriaBuilder.greaterThan(path, timeValue);
            case LESS_THAN:
                return criteriaBuilder.lessThan(path, timeValue);
            default:
                break;
            }
        } else if (isLocalDateTime(javaType)) {
            var path = root.<LocalDateTime> get(filter.getPropertyId());
            var dateValue = LocalDate.parse(value);
            var minValue = LocalDateTime.of(dateValue, LocalTime.MIN);
            var maxValue = LocalDateTime.of(dateValue, LocalTime.MAX);
            switch (filter.getMatcher()) {
            case EQUALS:
                return criteriaBuilder.between(path, minValue, maxValue);
            case CONTAINS:
                throw new IllegalArgumentException(
                        "A datetime cannot be filtered using contains");
            case GREATER_THAN:
                return criteriaBuilder.greaterThan(path, maxValue);
            case LESS_THAN:
                return criteriaBuilder.lessThan(path, minValue);
            default:
                break;
            }
        } else if (javaType.isEnum()) {
            var enumValue = toEnum(javaType.asSubclass(Enum.class), value);

            switch (filter.getMatcher()) {
            case EQUALS:
                return criteriaBuilder.equal(propertyPath, enumValue);
            case CONTAINS:
                throw new IllegalArgumentException(
                        "An enum cannot be filtered using contains");
            case GREATER_THAN:
                throw new IllegalArgumentException(
                        "An enum cannot be filtered using greater than");
            case LESS_THAN:
                throw new IllegalArgumentException(
                        "An enum cannot be filtered using less than");
            default:
                break;
            }
        }
        throw new IllegalArgumentException("No implementation for " + javaType
                + " using " + filter.getMatcher() + ".");
    }

    /**
     * Resolves a filter value to an enum constant. The value is the name of the
     * constant or the value it is serialized as, which is what a generated
     * TypeScript enum holds. A name wins over a serialized value.
     */
    private static <E extends Enum<E>> E toEnum(Class<E> enumType,
            String value) {
        try {
            return Enum.valueOf(enumType, value);
        } catch (IllegalArgumentException e) {
            // Compared as written, so that neither an ordinal nor an unknown
            // value the enum reads leniently resolves to a constant
            var serialized = SerializedEnum.MAPPER.writeValueAsString(value);
            for (E constant : enumType.getEnumConstants()) {
                if (serialized.equals(
                        SerializedEnum.MAPPER.writeValueAsString(constant))) {
                    return constant;
                }
            }
            throw e;
        }
    }

    // Built on first use only, as most filters never need it
    private static final class SerializedEnum {
        private static final ObjectMapper MAPPER = new JacksonObjectMapperFactory.Json()
                .build();
    }

    private boolean isNumber(Class<?> javaType) {
        return javaType == int.class || javaType == Integer.class
                || javaType == long.class || javaType == Long.class
                || javaType == float.class || javaType == Float.class
                || javaType == double.class || javaType == Double.class;
    }

    private Path<String> getPath(String propertyId, Root<T> root) {
        String[] parts = propertyId.split("\\.");
        Path<String> path = root.get(parts[0]);
        int i = 1;
        while (i < parts.length) {
            path = path.get(parts[i]);
            i++;
        }
        return path;
    }

    private Class<?> getJavaType(String propertyId, Root<T> root) {
        if (propertyId.contains(".")) {
            String[] parts = propertyId.split("\\.");
            Path<?> path = root.get(parts[0]);
            int i = 1;
            while (i < parts.length) {
                path = path.get(parts[i]);
                i++;
            }
            return path.getJavaType();
        } else {
            return root.get(propertyId).getJavaType();
        }
    }

    private boolean isBoolean(Class<?> javaType) {
        return javaType == boolean.class || javaType == Boolean.class;
    }

    private boolean isLocalDate(Class<?> javaType) {
        return javaType == java.time.LocalDate.class;
    }

    private boolean isLocalTime(Class<?> javaType) {
        return javaType == java.time.LocalTime.class;
    }

    private boolean isLocalDateTime(Class<?> javaType) {
        return javaType == java.time.LocalDateTime.class;
    }
}
