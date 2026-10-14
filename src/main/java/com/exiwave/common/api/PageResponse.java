package com.exiwave.common.api;

import org.springframework.data.domain.Page;

import java.util.List;
import java.util.function.Function;

/** Bounded page. Every list endpoint is paginated; there are no unbounded result sets. */
public record PageResponse<T>(List<T> items, int page, int size, long totalItems, int totalPages, boolean hasNext) {
    public static <E, T> PageResponse<T> from(Page<E> page, Function<E, T> mapper) {
        return new PageResponse<>(page.getContent().stream().map(mapper).toList(), page.getNumber(), page.getSize(),
                page.getTotalElements(), page.getTotalPages(), page.hasNext());
    }
}
