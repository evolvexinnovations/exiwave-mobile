package com.exiwave.gifs;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class GifServiceTest {
    private final ObjectMapper mapper = new ObjectMapper();

    private static final String BODY = """
            {"data":[
              {"id":"a1","title":"Happy dance","images":{
                 "original":{"url":"https://g/a1.gif","mp4":"https://g/a1.mp4","webp":"https://g/a1.webp","width":"480","height":"270"},
                 "fixed_width":{"url":"https://g/a1_200.gif","size":"812345","webp":"https://g/a1_200.webp","webp_size":"345678"},
                 "fixed_width_small":{"url":"https://g/a1_100.gif","webp":"https://g/a1_100.webp"}}},
              {"id":"a2","title":"","images":{
                 "original":{"url":"https://g/a2.gif","width":"100","height":"100"},
                 "fixed_width":{"url":"https://g/a2_200.gif","size":"12000"}}},
              {"id":"big","images":{"original":{"url":"https://g/big.gif","mp4":"https://g/big.mp4"},
                 "fixed_width":{"url":"https://g/big_200.gif","size":"9000000"}}},
              {"title":"no id","images":{"original":{"url":"https://g/x.gif"}}}
            ]}""";

    @Test
    void parse_prefersMp4_addsResendableImage_skipsHugeAndBroken() throws Exception {
        List<GifService.Item> items = GifService.parse(mapper.readTree(BODY), GifService.Kind.GIFS);
        assertThat(items).extracting(GifService.Item::id).containsExactly("a1", "a2");
        GifService.Item a1 = items.get(0);
        assertThat(a1.url()).isEqualTo("https://g/a1.mp4");
        assertThat(a1.previewUrl()).isEqualTo("https://g/a1_100.webp");
        assertThat(a1.width()).isEqualTo(480);
        assertThat(a1.height()).isEqualTo(270);
        assertThat(a1.gifUrl()).isEqualTo("https://g/a1_200.webp");
        assertThat(a1.gifMime()).isEqualTo("image/webp");
        assertThat(a1.gifBytes()).isEqualTo(345678L);
        GifService.Item a2 = items.get(1);
        assertThat(a2.url()).isEqualTo("https://g/a2.gif");
        assertThat(a2.gifUrl()).isEqualTo("https://g/a2_200.gif");
        assertThat(a2.gifMime()).isEqualTo("image/gif");
        assertThat(a2.gifBytes()).isEqualTo(12000L);
    }

    @Test
    void parse_stickersKeepTransparency() throws Exception {
        List<GifService.Item> items = GifService.parse(mapper.readTree(BODY), GifService.Kind.STICKERS);
        assertThat(items.get(0).url()).isEqualTo("https://g/a1.webp");
    }
}
