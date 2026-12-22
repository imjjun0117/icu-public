package com.monitoring.agent.notice;

import java.io.IOException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.parser.Parser;
import org.jsoup.safety.Cleaner;
import org.jsoup.safety.Safelist;
import org.springframework.stereotype.Component;

@Component
class KisaClient {
    static final String SITE = "https://www.boho.or.kr";
    private static final String FEED = SITE + "/kr/rss.do?bbsId=B0000133";
    private static final Pattern NOTICE_ID = Pattern.compile("[?&]nttId=(\\d{1,15})(?:&|$)");
    private static final Pattern DOWNLOAD =
            Pattern.compile("fileDown\\('([\\w=-]+)',\\s*'(\\d+)',\\s*'B0000133'\\);?");
    private static final Pattern IMAGE =
            Pattern.compile(
                    "data:image/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\\s]+",
                    Pattern.CASE_INSENSITIVE);
    private static final Safelist ALLOWED =
            Safelist.none()
                    .addTags(
                            "p",
                            "div",
                            "span",
                            "strong",
                            "b",
                            "i",
                            "em",
                            "u",
                            "s",
                            "sub",
                            "sup",
                            "h2",
                            "h3",
                            "h4",
                            "ul",
                            "ol",
                            "li",
                            "br",
                            "hr",
                            "blockquote",
                            "pre",
                            "code",
                            "table",
                            "caption",
                            "thead",
                            "tbody",
                            "tfoot",
                            "tr",
                            "th",
                            "td",
                            "a",
                            "img")
                    .addAttributes("th", "colspan", "rowspan", "scope")
                    .addAttributes("td", "colspan", "rowspan")
                    .addAttributes("a", "href")
                    .addProtocols("a", "href", "http", "https")
                    .addEnforcedAttribute("a", "target", "_blank")
                    .addEnforcedAttribute("a", "rel", "noopener noreferrer")
                    .addAttributes("img", "src", "alt");

    record Entry(long id, String title, LocalDate publishedOn) {}

    record Attachment(String name, String url) {}

    record Detail(String html, String text, List<Attachment> attachments) {}

    static String sourceUrl(long id) {
        return SITE + "/kr/bbs/view.do?bbsId=B0000133&menuNo=205020&nttId=" + id;
    }

    private String fetch(String url, int maxBytes) throws IOException {
        var response =
                Jsoup.connect(url)
                        .timeout(15000)
                        .followRedirects(false)
                        .maxBodySize(maxBytes + 1)
                        .execute();
        if (response.statusCode() != 200 || response.bodyAsBytes().length > maxBytes) {
            throw new IOException("Unexpected KISA response");
        }
        return response.body();
    }

    List<Entry> feed() throws IOException {
        return parseFeed(fetch(FEED, 1024 * 1024));
    }

    static List<Entry> parseFeed(String xml) throws IOException {
        var items = Jsoup.parse(xml, FEED, Parser.xmlParser()).select("rss > channel > item");
        List<Entry> entries = new ArrayList<>();
        for (Element item : items) {
            String title = item.select("title").text().strip();
            var id = NOTICE_ID.matcher(item.select("link").text().strip());
            if (title.isBlank() || !id.find()) {
                continue;
            }
            try {
                entries.add(
                        new Entry(
                                Long.parseLong(id.group(1)),
                                title,
                                LocalDate.parse(item.select("pubDate").text().strip())));
            } catch (java.time.format.DateTimeParseException ignored) {
                // 날짜가 잘못된 한 건 때문에 나머지 공지 수집을 중단하지 않는다.
            }
        }
        if (entries.isEmpty()) {
            throw new IOException("No KISA notices in feed");
        }
        return entries;
    }

    Detail detail(long id) throws IOException {
        String url = sourceUrl(id);
        return parseDetail(Jsoup.parse(fetch(url, 16 * 1024 * 1024), url));
    }

    static Detail parseDetail(Document page) throws IOException {
        Element content = page.selectFirst(".content_html");
        if (content == null) {
            throw new IOException("Missing KISA article");
        }
        List<Attachment> attachments = new ArrayList<>();
        for (Element link : page.select("a[onclick]")) {
            var file = DOWNLOAD.matcher(link.attr("onclick").strip());
            if (file.matches()) {
                String url =
                        SITE
                                + "/common/cmm/fms/FileDown.do?atchFileId="
                                + file.group(1)
                                + "&fileSn="
                                + file.group(2)
                                + "&bbsId=B0000133";
                attachments.add(new Attachment(link.text(), url));
            }
        }

        // KISA는 일부 공지 전체를 인라인 이미지로 게시한다.
        for (Element image : content.select("img")) {
            if (!image.hasAttr("alt")) {
                image.attr("alt", "KISA 보안공지 본문 이미지");
            }
            String src = image.attr("src").strip();
            if (IMAGE.matcher(src).matches()) {
                image.attr("src", src);
            } else if (image.absUrl("src").startsWith(SITE + "/")) {
                image.attr("src", image.absUrl("src"));
            } else {
                image.remove();
            }
        }
        Document fragment = Document.createShell(page.location());
        fragment.body().appendChild(content);
        Document clean = new Cleaner(ALLOWED).clean(fragment);
        clean.outputSettings().prettyPrint(false);
        Element body = clean.body();
        if (body.text().isBlank() && body.select("img").isEmpty()) {
            throw new IOException("Empty KISA article");
        }
        return new Detail(body.html(), body.text(), attachments);
    }
}
