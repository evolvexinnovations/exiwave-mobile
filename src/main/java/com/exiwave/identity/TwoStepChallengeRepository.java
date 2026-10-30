package com.exiwave.identity;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface TwoStepChallengeRepository extends JpaRepository<TwoStepChallenge, UUID> {}
