package com.exiwave.identity;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class SingleDeviceTest {
    @Test
    void phonesAndLinkedDevicesAreSeparateClasses() {
        assertThat(AuthService.isPhone(Platform.ANDROID)).isTrue();
        assertThat(AuthService.isPhone(Platform.IOS)).isTrue();
        assertThat(AuthService.isPhone(Platform.OTHER)).isTrue();
        assertThat(AuthService.isPhone(Platform.WEB)).isFalse();
    }
}
