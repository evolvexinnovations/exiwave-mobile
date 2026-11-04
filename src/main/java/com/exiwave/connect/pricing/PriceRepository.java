package com.exiwave.connect.pricing;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface PriceRepository extends JpaRepository<PriceEntry, String> {
    List<PriceEntry> findAllByOrderBySortOrderAsc();
}
