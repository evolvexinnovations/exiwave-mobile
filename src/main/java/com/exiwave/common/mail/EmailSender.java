package com.exiwave.common.mail;

/** Sends one plain-text transactional email. Returns false when it could not be sent (never throws). */
public interface EmailSender {
    boolean send(String to, String subject, String body);

    /** False when no provider is configured (the feature should say so instead of pretending). */
    default boolean available() { return true; }

    String name();
}
