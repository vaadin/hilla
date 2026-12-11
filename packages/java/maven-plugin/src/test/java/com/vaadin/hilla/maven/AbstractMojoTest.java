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
package com.vaadin.hilla.maven;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.List;
import java.util.Set;

import org.apache.maven.api.plugin.testing.MojoTest;
import org.apache.maven.artifact.DefaultArtifact;
import org.apache.maven.artifact.handler.DefaultArtifactHandler;
import org.apache.maven.model.Build;
import org.apache.maven.project.MavenProject;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;

import com.vaadin.hilla.engine.EngineAutoConfiguration;

/**
 * Base class for Engine Maven plugin tests. Mojos are created by the
 * {@link MojoTest} extension of
 * {@code "org.apache.maven.plugin-testing:maven-plugin-testing-harness"};
 * inject them with {@code @InjectMojo} on a test method parameter.
 */
@MojoTest
public class AbstractMojoTest {
    private Path buildDirectory;
    private EngineAutoConfiguration engineConfiguration;
    private Path outputDirectory;
    private MavenProject project;
    private Path temporaryDirectory;

    @BeforeEach
    public void setUpMojoTest() throws Exception {
        temporaryDirectory = Files.createTempDirectory(getClass().getName());
        buildDirectory = temporaryDirectory.resolve("build");
        outputDirectory = buildDirectory.resolve("classes");
        Files.createDirectories(outputDirectory);
        // Add fake com.vaadin.hilla.EndpointController class to make project
        // detected as Hilla project with endpoints.
        Files.createDirectories(
                buildDirectory.resolve("test-classes/com/vaadin/hilla"));
        Files.createFile(buildDirectory.resolve(
                "test-classes/com/vaadin/hilla/EndpointController.class"));

        // Maven project is not initialized on the mojo, setup a mock manually
        project = createMavenProject();

        engineConfiguration = new EngineAutoConfiguration.Builder()
                .baseDir(temporaryDirectory)
                .browserCallableFinder((conf) -> List.of()).build();
        EngineAutoConfiguration.setDefault(engineConfiguration);
    }

    @AfterEach
    public void tearDownMojoTest() throws Exception {
        try (var paths = Files.walk(temporaryDirectory)) {
            var pathList = paths.sorted(Comparator.reverseOrder()).toList();
            for (var path : pathList) {
                Files.delete(path);
            }
        }
    }

    protected Path getBuildDirectory() {
        return buildDirectory;
    }

    protected EngineAutoConfiguration getEngineConfiguration() {
        return engineConfiguration;
    }

    protected MavenProject getMavenProject() {
        return project;
    }

    protected Path getTemporaryDirectory() {
        return temporaryDirectory;
    }

    MavenProject createMavenProject() {
        MavenProject project = new MavenProject();
        project.setGroupId("com.vaadin.testing");
        project.setArtifactId("my-application");
        project.setFile(temporaryDirectory.resolve("pom.xml").toFile());
        project.setBuild(new Build());
        project.getBuild().setFinalName("finalName");
        project.getBuild().setDirectory("build");
        project.getBuild().setOutputDirectory("build/classes");

        DefaultArtifactHandler artifactHandler = new DefaultArtifactHandler();
        artifactHandler.setAddedToClasspath(true);
        DefaultArtifact artifact = new DefaultArtifact(
                "com.vaadin.hilla.testing", "mock-hilla", "1.0", "compile",
                "jar", null, artifactHandler);
        artifact.setFile(buildDirectory.resolve("test-classes").toFile());
        project.setArtifacts(Set.of(artifact));
        return project;
    }

}
