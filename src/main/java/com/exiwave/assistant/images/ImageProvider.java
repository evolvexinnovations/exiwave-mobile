package com.exiwave.assistant.images;

import java.util.Optional;

/** Turns a prompt into one image. Implementations never log or store the prompt or the image. */
public interface ImageProvider {
    /** The image, or empty when the provider failed / refused (the reason is kept for diagnostics only). */
    Optional<Image> generate(String prompt);

    boolean enabled();

    record Image(byte[] bytes, String mime) {}

    ImageProvider DISABLED = new ImageProvider() {
        @Override public Optional<Image> generate(String prompt) { return Optional.empty(); }
        @Override public boolean enabled() { return false; }
    };
}
