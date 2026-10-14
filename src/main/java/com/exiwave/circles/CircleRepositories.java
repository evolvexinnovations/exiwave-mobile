package com.exiwave.circles;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public final class CircleRepositories {
    private CircleRepositories() {}

    public interface Circles extends JpaRepository<Circle, UUID> {}

    public interface Members extends JpaRepository<CircleMember, UUID> {
        Optional<CircleMember> findByCircleIdAndUserId(UUID circleId, UUID userId);
        List<CircleMember> findByCircleIdAndState(UUID circleId, String state);
        long countByCircleIdAndState(UUID circleId, String state);
        Page<CircleMember> findByUserIdAndState(UUID userId, String state, Pageable pageable);
        List<CircleMember> findByUserId(UUID userId);
        @Modifying @Query("delete from CircleMember m where m.userId = :userId")
        int deleteByUserId(UUID userId);
    }

    public interface Items extends JpaRepository<CircleItem, UUID> {
        @Query("select i from CircleItem i where i.circleId = :circleId and i.deletedAt is null order by i.createdAt desc")
        Page<CircleItem> listAll(UUID circleId, Pageable pageable);
        @Query("select i from CircleItem i where i.circleId = :circleId and i.deletedAt is null and i.type = :type order by i.createdAt desc")
        Page<CircleItem> listByType(UUID circleId, String type, Pageable pageable);
        Optional<CircleItem> findByIdAndCircleId(UUID id, UUID circleId);
        @Modifying @Query("update CircleItem i set i.assignedTo = null where i.assignedTo = :userId")
        int unassign(UUID userId);
        @Modifying @Query("update CircleItem i set i.deletedAt = CURRENT_TIMESTAMP where i.createdBy = :userId and i.deletedAt is null")
        int softDeleteByAuthor(UUID userId);
    }
}
