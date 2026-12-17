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

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.junit.runners.BlockJUnit4ClassRunner;
import org.openqa.selenium.By;
import org.openqa.selenium.WindowType;

import com.vaadin.flow.component.button.testbench.ButtonElement;
import com.vaadin.flow.testutil.ChromeBrowserTest;
import com.vaadin.testbench.parallel.Browser;

/**
 * Tests that a value signal holding a bean is kept in sync between two clients
 * and the server. The two clients are two browser windows of the same driver,
 * so the tests switch between them by window handle.
 */
@RunWith(BlockJUnit4ClassRunner.class)
public class ValueSignalIT extends ChromeBrowserTest {

    private static final String INITIAL = "Initial [initial] (no nickname)";

    private String firstWindow;
    private String secondWindow;

    @Override
    @Before
    public void setup() throws Exception {
        setDesiredCapabilities(Browser.CHROME.getDesiredCapabilities());
        super.setup();

        openValueView();
        firstWindow = getDriver().getWindowHandle();
        // The signal is shared by all tests, so it has to be reset first
        clickButton("resetBtn");
        waitForProfile(INITIAL);

        getDriver().switchTo().newWindow(WindowType.WINDOW);
        secondWindow = getDriver().getWindowHandle();
        openValueView();
        waitForProfile(INITIAL);

        switchToWindow(firstWindow);
    }

    @Test
    public void setValue_isSameForTheOtherClientAndTheServer() {
        setProfile("Alice", "admin,dev", "");
        waitForProfile("Alice [admin, dev] (no nickname)");
        waitForServerProfile("Alice [admin, dev] (no nickname)");

        switchToWindow(secondWindow);
        waitForProfile("Alice [admin, dev] (no nickname)");
        setProfile("Bob", "", "Bobby");
        waitForProfile("Bob [] Bobby");

        switchToWindow(firstWindow);
        waitForProfile("Bob [] Bobby");
        waitForServerProfile("Bob [] Bobby");
    }

    @Test
    public void valueSetOnTheServer_isVisibleToBothClients() {
        setProfile("Alice", "admin", "Al");
        waitForProfile("Alice [admin] Al");

        switchToWindow(secondWindow);
        waitForProfile("Alice [admin] Al");
        clickButton("resetBtn");
        waitForProfile(INITIAL);

        switchToWindow(firstWindow);
        waitForProfile(INITIAL);
    }

    private void openValueView() {
        getDriver().get(getRootURL() + "/SharedValueSignal");
        waitForElementPresent(By.id("profile"));
    }

    private void switchToWindow(String handle) {
        getDriver().switchTo().window(handle);
    }

    private void setProfile(String name, String tags, String nickname) {
        setInput("nameInput", name);
        setInput("tagsInput", tags);
        setInput("nicknameInput", nickname);
        clickButton("setBtn");
    }

    private void setInput(String id, String value) {
        var input = getDriver().findElement(By.id(id));
        input.clear();
        input.sendKeys(value);
    }

    private void waitForProfile(String expected) {
        waitUntil(driver -> driver.findElement(By.id("profile")).getText()
                .equals(expected));
    }

    private void waitForServerProfile(String expected) {
        waitUntil(driver -> {
            clickButton("fetchBtn");
            return driver.findElement(By.id("fromServer")).getText()
                    .equals(expected);
        });
    }

    private void clickButton(String id) {
        $(ButtonElement.class).id(id).click();
    }
}
