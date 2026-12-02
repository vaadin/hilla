/*
 * Copyright 2000-2026 Vaadin Ltd.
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
import java.util.Map;

import org.junit.Assert;
import org.junit.Before;
import org.junit.Test;
import org.openqa.selenium.By;
import org.openqa.selenium.WebDriver;
import org.openqa.selenium.WrapsDriver;
import org.openqa.selenium.chromium.HasCdp;
import org.openqa.selenium.support.ui.ExpectedConditions;

import com.vaadin.flow.testutil.ChromeBrowserTest;
import com.vaadin.hilla.test.signals.flow.FlowPushView;

/**
 * Checks that Flow's push in a Hilla application uses websockets in the
 * embedded server. If the websocket endpoint for Flow's servlet is not set up,
 * push still works but falls back to long polling, which nothing else would
 * notice.
 */
public class FlowPushIT extends ChromeBrowserTest {

    @Override
    @Before
    public void setup() throws Exception {
        super.setup();
        // Records the websockets the page opens, before any page script runs
        WebDriver driver = ((WrapsDriver) getDriver()).getWrappedDriver();
        ((HasCdp) driver).executeCdpCommand(
                "Page.addScriptToEvaluateOnNewDocument",
                Map.of("source", "window.openedWebSockets = [];"
                        + "const NativeWebSocket = window.WebSocket;"
                        + "window.WebSocket = class extends NativeWebSocket {"
                        + "  constructor(...args) {" + "    super(...args);"
                        + "    this.addEventListener('open', () =>"
                        + "      window.openedWebSockets.push(this.url));"
                        + "  }" + "};"));
        getDriver().get(getRootURL() + "/flow-push");
    }

    @Test
    public void pushFromServer_usesWebsocket() {
        waitUntil(ExpectedConditions.textToBe(By.id("status"),
                FlowPushView.PUSHED_TEXT));

        @SuppressWarnings("unchecked")
        List<String> openedWebSockets = (List<String>) executeScript(
                "return window.openedWebSockets;");
        Assert.assertTrue(
                "Flow push did not open a websocket, so it fell back to "
                        + "long polling. Opened websockets: "
                        + openedWebSockets,
                openedWebSockets.stream()
                        // Dev tools opens its own websocket to the push URL
                        // in development mode, without a UI id
                        .anyMatch(url -> url.contains("v-r=push")
                                && url.contains("v-uiId=")));
    }
}
