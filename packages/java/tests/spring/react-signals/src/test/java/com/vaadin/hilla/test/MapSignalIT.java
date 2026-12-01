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
package com.vaadin.hilla.test;

import java.util.List;

import org.junit.Assert;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.junit.runners.BlockJUnit4ClassRunner;
import org.openqa.selenium.By;
import org.openqa.selenium.WebElement;
import org.openqa.selenium.WindowType;

import com.vaadin.flow.component.button.testbench.ButtonElement;
import com.vaadin.flow.testutil.ChromeBrowserTest;
import com.vaadin.testbench.parallel.Browser;

/**
 * Tests that a map signal is kept in sync between two clients. The two clients
 * are two browser windows of the same driver, so the tests switch between them
 * by window handle.
 */
@RunWith(BlockJUnit4ClassRunner.class)
public class MapSignalIT extends ChromeBrowserTest {

    private String firstWindow;
    private String secondWindow;

    @Override
    @Before
    public void setup() throws Exception {
        setDesiredCapabilities(Browser.CHROME.getDesiredCapabilities());
        super.setup();

        openMapView();
        firstWindow = getDriver().getWindowHandle();
        // The map is shared by all tests, so it has to be emptied first
        clickButton("clearBtn");
        waitForEntryCount(0);

        getDriver().switchTo().newWindow(WindowType.WINDOW);
        secondWindow = getDriver().getWindowHandle();
        openMapView();
        waitForEntryCount(0);

        switchToWindow(firstWindow);
    }

    @Test
    public void putEntry_isVisibleToTheOtherClient() {
        put("name", "Alice");
        waitForEntries(List.of("name=Alice"));

        switchToWindow(secondWindow);
        waitForEntries(List.of("name=Alice"));
    }

    @Test
    public void putToExistingKey_updatesTheEntryForTheOtherClient() {
        put("name", "Alice");
        waitForEntries(List.of("name=Alice"));

        switchToWindow(secondWindow);
        waitForEntries(List.of("name=Alice"));
        put("name", "Bob");
        waitForEntries(List.of("name=Bob"));

        switchToWindow(firstWindow);
        waitForEntries(List.of("name=Bob"));
    }

    @Test
    public void removedEntry_isRemovedForTheOtherClient() {
        put("a", "1");
        waitForEntryCount(1);
        put("b", "2");
        waitForEntries(List.of("a=1", "b=2"));

        switchToWindow(secondWindow);
        waitForEntries(List.of("a=1", "b=2"));
        setKey("a");
        clickButton("removeBtn");
        waitForEntries(List.of("b=2"));

        switchToWindow(firstWindow);
        waitForEntries(List.of("b=2"));
    }

    @Test
    public void putIfAbsentOnTheServer_isVisibleToBothClients() {
        putIfAbsent("name", "Alice");
        waitForEntries(List.of("name=Alice"));

        switchToWindow(secondWindow);
        waitForEntries(List.of("name=Alice"));

        // The key is already in use, so the existing entry is kept
        putIfAbsent("name", "Bob");
        putIfAbsent("other", "Carol");
        waitForEntries(List.of("name=Alice", "other=Carol"));

        switchToWindow(firstWindow);
        waitForEntries(List.of("name=Alice", "other=Carol"));
    }

    private void openMapView() {
        getDriver().get(getRootURL() + "/SharedMapSignal");
        waitForElementPresent(By.id("entryCount"));
        waitUntil(driver -> !$("h3").id("entryCount").getText().isEmpty());
    }

    private void switchToWindow(String handle) {
        getDriver().switchTo().window(handle);
    }

    private void setKey(String key) {
        var input = getDriver().findElement(By.id("keyInput"));
        input.clear();
        input.sendKeys(key);
    }

    private void setKeyAndValue(String key, String value) {
        setKey(key);
        var input = getDriver().findElement(By.id("valueInput"));
        input.clear();
        input.sendKeys(value);
    }

    private void put(String key, String value) {
        setKeyAndValue(key, value);
        clickButton("putBtn");
    }

    private void putIfAbsent(String key, String value) {
        setKeyAndValue(key, value);
        clickButton("putIfAbsentBtn");
    }

    private void waitForEntryCount(int count) {
        waitUntil(driver -> $("h3").id("entryCount").getText()
                .equals("Count: " + count));
    }

    private void waitForEntries(List<String> expected) {
        waitUntil(driver -> getEntries().equals(expected));
        Assert.assertEquals(expected, getEntries());
    }

    private List<String> getEntries() {
        return getDriver().findElements(By.cssSelector("[data-testid='entry']"))
                .stream().map(WebElement::getText).toList();
    }

    private void clickButton(String id) {
        $(ButtonElement.class).id(id).click();
    }
}
