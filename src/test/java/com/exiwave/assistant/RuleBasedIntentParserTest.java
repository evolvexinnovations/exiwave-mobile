package com.exiwave.assistant;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class RuleBasedIntentParserTest {
    private final RuleBasedIntentParser p = new RuleBasedIntentParser();

    @Test
    void recognisesApprovedScope() {
        assertThat(p.parse("@exi, call Mom", List.of()).type()).isEqualTo(Intent.Type.CALL_CONTACT);
        assertThat(p.parse("call Mom", List.of()).slot("who")).isEqualTo("Mom");
        assertThat(p.parse("video call Dad", List.of()).slot("media")).isEqualTo("VIDEO");
        Intent add = p.parse("@exi add milk to my shopping list", List.of());
        assertThat(add.type()).isEqualTo(Intent.Type.ADD_SHOPPING_ITEM);
        assertThat(add.slot("item")).isEqualTo("milk");
        Intent rem = p.parse("remind me at 6 PM to call the plumber", List.of());
        assertThat(rem.type()).isEqualTo(Intent.Type.CREATE_REMINDER);
        assertThat(rem.slot("when")).isEqualTo("at 6 PM");
        assertThat(rem.slot("task")).isEqualTo("call the plumber");
        assertThat(p.parse("play lo-fi beats on youtube", List.of()).type()).isEqualTo(Intent.Type.SEARCH_YOUTUBE);
        assertThat(p.parse("play jazz on spotify", List.of()).slot("query")).isEqualTo("jazz");
        assertThat(p.parse("remember that my car is parked on level 3", List.of()).type()).isEqualTo(Intent.Type.REMEMBER);
    }

    @Test
    void musicRequestsAsPeopleActuallyTypeThem() {
        Intent yt = p.parse("play songs in YouTube", List.of());
        assertThat(yt.type()).isEqualTo(Intent.Type.SEARCH_YOUTUBE);
        assertThat(yt.slot("query")).isEqualTo("songs");
        Intent sp = p.parse("can you play songs in spotify", List.of());
        assertThat(sp.type()).isEqualTo(Intent.Type.SEARCH_SPOTIFY);
        assertThat(sp.slot("query")).isEqualTo("songs");
        assertThat(p.parse("play Naatu Naatu youtube", List.of()).slot("query")).isEqualTo("Naatu Naatu");
        assertThat(p.parse("open youtube and play arijit singh songs", List.of()).slot("query")).isEqualTo("arijit singh songs");
        assertThat(p.parse("spotify play lo-fi", List.of()).type()).isEqualTo(Intent.Type.SEARCH_SPOTIFY);
        assertThat(p.parse("please play telugu hits on spotify please", List.of()).slot("query")).isEqualTo("telugu hits");
        assertThat(p.parse("watch cricket highlights on youtube!", List.of()).slot("query")).isEqualTo("cricket highlights");
        assertThat(p.parse("what is youtube", List.of()).type()).isEqualTo(Intent.Type.UNSUPPORTED);
    }

    @Test
    void callMediaDefaultsToAudioUnlessVideoRequested() {
        assertThat(p.parse("call Bob", List.of()).slot("media")).isEqualTo("AUDIO");       // no media → AUDIO
        assertThat(p.parse("call Bob on video", List.of()).slot("media")).isEqualTo("VIDEO");
        assertThat(p.parse("call Bob on audio", List.of()).slot("media")).isEqualTo("AUDIO");
        assertThat(p.parse("facetime Alice", List.of()).slot("media")).isEqualTo("VIDEO"); // video-call pattern
    }

    @Test
    void shoppingListNameIsOptional() {
        Intent named = p.parse("add apples to my grocery list", List.of());
        assertThat(named.type()).isEqualTo(Intent.Type.ADD_SHOPPING_ITEM);
        assertThat(named.slot("item")).isEqualTo("apples");
        assertThat(named.slot("list")).isEqualTo("grocery");
        Intent unnamed = p.parse("add eggs to my list", List.of());
        assertThat(unnamed.slot("item")).isEqualTo("eggs");
        assertThat(unnamed.slot("list")).isNull();                                         // no named list
    }

    @Test
    void reminderTaskVariants() {
        Intent taskFirst = p.parse("remind me to buy milk at 5pm", List.of());
        assertThat(taskFirst.slot("task")).isEqualTo("buy milk");
        assertThat(taskFirst.slot("when")).isEqualTo("at 5pm");
        Intent noTask = p.parse("remind me at 6 pm", List.of());
        assertThat(noTask.slot("task")).isEqualTo("Reminder");                             // default when no task given
        assertThat(noTask.slot("when")).isEqualTo("at 6 pm");
    }

    @Test
    void everythingElseIsUnsupported() {
        assertThat(p.parse("transfer 500 rupees to Bob", List.of()).type()).isEqualTo(Intent.Type.UNSUPPORTED);
        assertThat(p.parse("delete all my messages", List.of()).type()).isEqualTo(Intent.Type.UNSUPPORTED);
    }

    @Test
    void parserNameIsRules() {
        assertThat(p.name()).isEqualTo("rules");
    }

    @Test
    void shoppingAddsAsSpeechToTextHearsThem() {
        Intent a = p.parse("add curd milk so the shopping list", List.of());
        assertThat(a.type()).isEqualTo(Intent.Type.ADD_SHOPPING_ITEM);
        assertThat(a.slot("item")).isEqualTo("curd milk");
        assertThat(p.parse("hey exi add eggs too my list", List.of()).slot("item")).isEqualTo("eggs");
        assertThat(p.parse("put bread in the shopping list", List.of()).type()).isEqualTo(Intent.Type.ADD_SHOPPING_ITEM);
        assertThat(p.parse("add rice into my groceries list", List.of()).slot("list")).isEqualTo("groceries");
        assertThat(p.parse("add curd and milk so the shopping list", List.of()).slot("list")).isNull();
    }

    @Test
    void musicWithoutAPlatformPlaysOnYouTube() {
        // TC-374's example; must not depend on the language model being reachable.
        Intent a = p.parse("Play Orange movie songs", List.of());
        assertThat(a.type()).isEqualTo(Intent.Type.SEARCH_YOUTUBE);
        assertThat(a.slot("query")).isEqualTo("Orange movie songs");
        assertThat(p.parse("hey exi, put on some AR Rahman music please", List.of()).slot("query")).isEqualTo("AR Rahman music");
        assertThat(p.parse("play the Pushpa album", List.of()).slot("query")).isEqualTo("the Pushpa album");
        assertThat(p.parse("play arijit songs on spotify", List.of()).type()).isEqualTo(Intent.Type.SEARCH_SPOTIFY);
        assertThat(p.parse("play arijit songs on youtube", List.of()).slot("query")).isEqualTo("arijit songs");
        // Not music: left to the model.
        assertThat(p.parse("play a game with me", List.of()).type()).isEqualTo(Intent.Type.UNSUPPORTED);
        assertThat(p.parse("play chess", List.of()).type()).isEqualTo(Intent.Type.UNSUPPORTED);
    }
}
