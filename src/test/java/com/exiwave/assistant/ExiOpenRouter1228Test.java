package com.exiwave.assistant;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** 28 Dec (owner's AI spec): OpenRouter + Claude Haiku 4.5, all Indian languages, no duplicate paid calls. */
class ExiOpenRouter1228Test {

    @Test
    void openRouterGetsTheAppHeaders_otherProvidersDont() {
        assertThat(OpenAiCompatibleAnswerer.attributionHeaders("https://openrouter.ai/api/v1", "https://exiwave.org", "ExiWave"))
                .containsEntry("HTTP-Referer", "https://exiwave.org")
                .containsEntry("X-OpenRouter-Title", "ExiWave")
                .containsEntry("X-Title", "ExiWave");
        assertThat(OpenAiCompatibleAnswerer.attributionHeaders("https://api.openai.com/v1", "https://exiwave.org", "ExiWave")).isEmpty();
        assertThat(OpenAiCompatibleAnswerer.attributionHeaders("https://openrouter.ai/api/v1", "", "ExiWave")).isEmpty();
        assertThat(OpenAiCompatibleAnswerer.attributionHeaders("https://openrouter.ai/api/v1", "https://exiwave.org", " ")).containsEntry("X-Title", "ExiWave");
    }

    @Test
    void languageRule_coversIndianLanguagesScriptsAndNoForcedHindiOrEnglish() {
        String r = OpenAiCompatibleAnswerer.languageRule("te");
        assertThat(r).contains("Malayalam").contains("Kannada").contains("Bengali").contains("Marathi");
        assertThat(r).contains("Ninakku sukhamaano?").contains("Nee epdi irukka?").contains("Nuvvu ela unnav?").contains("Tum kaise ho?");
        assertThat(r).contains("Never switch to Hindi unless the user wrote Hindi");
        assertThat(r).contains("never switch to English unless the user wrote English");
        assertThat(r).contains("never translate their message unless they ask");
        assertThat(r).contains("one language in, one language out");
        assertThat(r).contains("that always wins over the app language");
        assertThat(r).contains("Don't introduce yourself");
        assertThat(OpenAiCompatibleAnswerer.languageRule("ml")).contains("SAME language and script");
        // what worked before stays
        assertThat(r).contains("mawa").contains("garu").contains("The tone never changes the facts");
    }

    @Test
    void sameQuestion_ignoresCaseAndSpacing_andKeepsTheTextOutOfTheKey() {
        assertThat(AssistantService.sameKey("Call  Mom ")).isEqualTo(AssistantService.sameKey("call mom"));
        assertThat(AssistantService.sameKey("call mom")).isNotEqualTo(AssistantService.sameKey("call dad"));
        assertThat(AssistantService.sameKey("my locker code is 4321")).doesNotContain("4321").hasSize(24);
        assertThat(AssistantService.duplicateMessage("te")).contains("ఒక్క క్షణం");
        assertThat(AssistantService.duplicateMessage(null)).contains("already answering");
    }
}
