package com.exiwave.messaging.chatsettings;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.UUID;

public final class ChatSettingsRepositories {
    private ChatSettingsRepositories() {}

    public interface Settings extends JpaRepository<ChatSetting, ChatSetting.Key> {
        List<ChatSetting> findByUserId(UUID userId);
        @Query("select count(s) from ChatSetting s where s.userId = :userId and s.pinnedAt is not null and s.conversationKey <> :except")
        long countPinnedExcept(UUID userId, String except);
        @Modifying @Query("delete from ChatSetting s where s.userId = :userId")
        int deleteByUserId(UUID userId);
    }

    public interface Starred extends JpaRepository<ChatStarred, ChatStarred.Key> {
        List<ChatStarred> findByUserIdOrderByStarredAtDesc(UUID userId);
        List<ChatStarred> findByUserIdAndConversationKey(UUID userId, String conversationKey);
        long countByUserId(UUID userId);
        @Modifying @Query("delete from ChatStarred s where s.userId = :userId and s.conversationKey = :key")
        int deleteByUserIdAndConversationKey(UUID userId, String key);
        @Modifying @Query("delete from ChatStarred s where s.userId = :userId")
        int deleteByUserId(UUID userId);
    }
}
