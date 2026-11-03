package com.exiwave.connect.industry;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface IndustryRepository extends JpaRepository<IndustryEntry, String> {
    List<IndustryEntry> findAllByOrderBySortOrderAscNameAsc();
    long countByParentCode(String parentCode);
}
