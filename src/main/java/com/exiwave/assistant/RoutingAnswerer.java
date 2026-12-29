package com.exiwave.assistant;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * 11 Dec (owner): hard questions go to a bigger model, everything else to the usual fast one (which keeps its own
 * backup provider). If the big model gives nothing (outage, quota, slow), the same request goes to the usual chain,
 * so routing can never make Exi worse than before. See {@link QuestionRouter} for what counts as hard.
 */
public class RoutingAnswerer implements AssistantAnswerer {
    private static final Logger log = LoggerFactory.getLogger(RoutingAnswerer.class);
    private final AssistantAnswerer usual;
    private final AssistantAnswerer big;
    private final io.micrometer.core.instrument.MeterRegistry metrics;

    public RoutingAnswerer(AssistantAnswerer usual, AssistantAnswerer big, io.micrometer.core.instrument.MeterRegistry metrics) {
        this.usual = usual;
        this.big = big;
        this.metrics = metrics;
    }

    private <T> Optional<T> route(String question, java.util.function.Function<AssistantAnswerer, Optional<T>> call) {
        if (QuestionRouter.isHard(question) && !BigModelBudget.allowed()) {
            count("usual_capped");   // 29 Dec: this person's big-model turns for today are used up
        } else if (QuestionRouter.isHard(question)) {
            count("big");
            Optional<T> r = call.apply(big);
            if (r.isPresent()) return r;
            count("big_failed");
            log.warn("exi big model gave no answer ({}); using the usual model", big.status().lastError());
        } else count("usual");
        return call.apply(usual);
    }

    private void count(String route) { if (metrics != null) metrics.counter("exiwave.exi.route", "model", route).increment(); }

    @Override public Optional<String> answer(AnswerContext ctx) { return route(ctx.question(), a -> a.answer(ctx)); }
    @Override public Optional<Reply> complete(List<Map<String, Object>> messages, List<ToolSpec> tools) {
        return route(QuestionRouter.lastUserText(messages), a -> a.complete(messages, tools));
    }
    @Override public Optional<String> draft(List<Map<String, Object>> messages, int maxTokens) { return usual.draft(messages, maxTokens); }
    @Override public boolean enabled() { return true; }
    @Override public Status status() { return usual.status(); }
}
