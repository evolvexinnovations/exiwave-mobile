package com.exiwave.connect.ai;

import java.util.List;

/**
 * A compact, human-reviewable plan for a chat workflow. Exi (or the rules fallback) produces this from the owner's description;
 * {@link BlueprintCompiler} turns it into nodes and edges. Keeping the model's output this small and typed means it can't
 * invent connectors, URLs, credentials or code — only texts, options and step kinds the builder already has.
 *
 * @param name     workflow name
 * @param welcome  first message after "Hi"
 * @param menuTitle text above the main menu
 * @param options  main-menu options (1–10)
 * @param missing  what the owner still has to set up (connect a system, write a text, add catalog items…)
 */
public record Blueprint(String name, String welcome, String menuTitle, List<Option> options, List<String> missing) {

    /** What choosing an option does. */
    public enum Action {
        /** Show a text, then offer the main menu. */
        INFO,
        /** Ask questions one by one, confirm, and open a task for the team. */
        FORM,
        /** Show published catalog items (products, courses, services) and their details. */
        PRODUCTS,
        /** Look something up in the business's own system (needs a connector the owner adds). */
        LOOKUP,
        /** Hand the chat to a person. */
        HANDOFF,
        /** Another menu. */
        SUBMENU,
        /** Ask the order number and answer from the shop's connected order system (Shopify, WooCommerce, Shiprocket, own API). */
        ORDER_STATUS,
        /** Ask the order number and reason, note the return / exchange in the order system, and give the team a task. */
        RETURN
    }

    /**
     * @param label    button / menu text (≤ 24 chars shown)
     * @param description optional one-liner
     * @param action   what happens
     * @param text     INFO text, FORM thank-you, HANDOFF message or LOOKUP intro
     * @param fields   FORM questions (or the LOOKUP reference question)
     * @param category PRODUCTS: catalog category filter (optional)
     * @param system   LOOKUP: which system to ask, in the owner's words (e.g. "hospital management software")
     * @param submenu  SUBMENU options (one level, no further submenus)
     * @param connectorId ORDER_STATUS / RETURN: the connected order system; LOOKUP: the connected system to ask (HTTP connectors of this organization)
     * @param lookupPath LOOKUP: the address to ask, with {answer} where the customer's answer goes (e.g. /accounts/{answer})
     * @param reply    LOOKUP: what the customer is told, with {field.path} for values from the answer (e.g. "Balance: ₹{balance}")
     */
    public record Option(String label, String description, Action action, String text, List<Field> fields, String category, String system, List<Option> submenu,
                         String connectorId, String lookupPath, String reply) {
        public Option(String label, String description, Action action, String text, List<Field> fields, String category, String system, List<Option> submenu) {
            this(label, description, action, text, fields, category, system, submenu, null, null, null);
        }
        public Option(String label, String description, Action action, String text, List<Field> fields, String category, String system, List<Option> submenu,
                      String connectorId) {
            this(label, description, action, text, fields, category, system, submenu, connectorId, null, null);
        }
    }

    /** One question; {@code variable} is the camelCase name the answer is stored under ({{vars.variable}}). */
    public record Field(String variable, String question, String type) {}
}
