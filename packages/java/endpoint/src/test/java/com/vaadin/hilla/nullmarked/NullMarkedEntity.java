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
package com.vaadin.hilla.nullmarked;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.jspecify.annotations.Nullable;

public class NullMarkedEntity {
    private String value;
    private @Nullable String nullableValue;
    private String getterNullableValue = "";
    private String setterNullableValue = "";
    private List<@Nullable String> nullableItems = new ArrayList<>();
    private List<String> getterNullableItems = new ArrayList<>();
    private List<String> setterNullableItems = new ArrayList<>();
    private List<String> items = new ArrayList<>();
    private Map<String, String> values = new HashMap<>();
    private Map<String, @Nullable String> nullableValues = new HashMap<>();

    public String getValue() {
        return value;
    }

    public void setValue(String value) {
        this.value = value;
    }

    public @Nullable String getNullableValue() {
        return nullableValue;
    }

    public void setNullableValue(@Nullable String nullableValue) {
        this.nullableValue = nullableValue;
    }

    // Only the getter declares the value nullable
    public @Nullable String getGetterNullableValue() {
        return getterNullableValue;
    }

    public void setGetterNullableValue(String getterNullableValue) {
        this.getterNullableValue = getterNullableValue;
    }

    // Only the setter declares the value nullable
    public String getSetterNullableValue() {
        return setterNullableValue;
    }

    public void setSetterNullableValue(@Nullable String setterNullableValue) {
        this.setterNullableValue = setterNullableValue;
    }

    // Only the field declares the items nullable
    public List<String> getNullableItems() {
        return nullableItems;
    }

    public void setNullableItems(List<String> nullableItems) {
        this.nullableItems = nullableItems;
    }

    // Only the getter declares the items nullable
    public List<@Nullable String> getGetterNullableItems() {
        return getterNullableItems;
    }

    public void setGetterNullableItems(List<String> getterNullableItems) {
        this.getterNullableItems = getterNullableItems;
    }

    // Only the setter declares the items nullable
    public List<String> getSetterNullableItems() {
        return setterNullableItems;
    }

    public void setSetterNullableItems(
            List<@Nullable String> setterNullableItems) {
        this.setterNullableItems = setterNullableItems;
    }

    public List<String> getItems() {
        return items;
    }

    public void setItems(List<String> items) {
        this.items = items;
    }

    public Map<String, String> getValues() {
        return values;
    }

    public Map<String, @Nullable String> getNullableValues() {
        return nullableValues;
    }
}
