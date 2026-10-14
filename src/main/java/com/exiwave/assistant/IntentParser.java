package com.exiwave.assistant;

import java.util.List;

/** Port for intent recognition. Output is advisory only: authorization and validation happen after. */
public interface IntentParser {
    Intent parse(String text, List<String> memory);
    String name();
}
