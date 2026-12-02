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
package com.vaadin.hilla.test.signals.flow;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import com.vaadin.flow.component.AttachEvent;
import com.vaadin.flow.component.Component;
import com.vaadin.flow.component.Tag;
import com.vaadin.flow.component.UI;
import com.vaadin.flow.dom.Element;
import com.vaadin.flow.router.Route;
import com.vaadin.flow.server.auth.AnonymousAllowed;

/**
 * A server-side Flow view that updates itself from a background thread, so the
 * update reaches the browser only through Flow's push connection.
 */
@Route("flow-push")
@AnonymousAllowed
@Tag("div")
public class FlowPushView extends Component {

    public static final String PUSHED_TEXT = "Pushed from the server";

    private final Element status = new Element("span")
            .setText("Waiting for push");

    public FlowPushView() {
        status.setAttribute("id", "status");
        getElement().appendChild(status);
    }

    @Override
    protected void onAttach(AttachEvent attachEvent) {
        UI ui = attachEvent.getUI();
        CompletableFuture.runAsync(
                () -> ui.access(() -> status.setText(PUSHED_TEXT)),
                CompletableFuture.delayedExecutor(1, TimeUnit.SECONDS));
    }
}
