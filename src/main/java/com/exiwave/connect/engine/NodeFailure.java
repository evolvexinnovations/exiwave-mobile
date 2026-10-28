package com.exiwave.connect.engine;

/** A node failed. {@code retryable} failures (timeouts, 5xx, 429, network) are retried per the node's policy. */
public class NodeFailure extends RuntimeException {
    private final String code;
    private final boolean retryable;
    private final Object output;

    public NodeFailure(String code, String message, boolean retryable) { this(code, message, retryable, null); }

    public NodeFailure(String code, String message, boolean retryable, Object output) {
        super(message, null, false, false);
        this.code = code;
        this.retryable = retryable;
        this.output = output;
    }

    public String code() { return code; }
    public boolean retryable() { return retryable; }
    public Object output() { return output; }
}
