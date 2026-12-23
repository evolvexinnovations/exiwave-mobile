package com.exiwave.identity;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface UserAvatarRepository extends JpaRepository<UserAvatar, UUID> {
    /** 23 Dec: the stored photo's type (to tell an animated GIF from a still photo) without loading its bytes. */
    @org.springframework.data.jpa.repository.Query("select a.contentType from UserAvatar a where a.userId = :userId")
    java.util.Optional<String> contentTypeOf(@org.springframework.data.repository.query.Param("userId") UUID userId);
}
