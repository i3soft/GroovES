---
type: decision
status: current
updated: 2026-12-19
tags: [publishing, maven]
---

# Coordinates are `io.github.i3soft:grooves`, package `io.github.i3soft.grooves`

Maven Central only publishes under a namespace whose owner is verified. `io.github.<org>` is
verified against the GitHub organisation that hosts the code, so it needs no domain DNS record and
follows the repository. The package matches the group so a reader can find the artifact from an
import.

Publishing goes through the `com.vanniktech.maven.publish` plugin to the Central Portal. The
credentials (`mavenCentralUsername`, `mavenCentralPassword`) and the signing key
(`signingInMemoryKey`, `signingInMemoryKeyPassword`) are Gradle properties supplied by the
publishing job, never committed. Without them the build still builds and `publishToMavenLocal`
works, which is all JitPack and Dymico's composite build need.
