package io.github.i3soft.grooves

/**
 * A {@code .vue} file's three sections.
 *
 * A Vue-mode Asset Dynamo is one file in the shape Vue made familiar:
 *
 * <pre>
 *     &lt;template name="invoice-list"&gt; ... &lt;/template&gt;
 *     &lt;script lang="groovy"&gt; class InvoiceList { ... } &lt;/script&gt;      or   &lt;script&gt; class InvoiceList { ... } &lt;/script&gt;
 *     &lt;style scoped&gt; ... &lt;/style&gt;
 * </pre>
 *
 * The platform owns this parser so that the editor's save-time check and whatever bundles the
 * file (keystone's {@code ksConvert} today) read the file identically. It cuts sections; it does
 * not compile anything.
 *
 * <b>A section tag counts only at the START OF A LINE.</b> The same words inside a comment or a
 * string -- "the &lt;style&gt; block applies to this component only" in a doc comment, say -- would
 * otherwise open the section there and swallow half the script into the CSS. The template is
 * taken to its LAST closing tag, because a Vue template may itself contain {@code <template v-if>}
 * blocks; script and style are taken to their first.
 */
class VueFile {

    /**
     * The three sections, each as {@code [attrs, body, line]} or null when absent. {@code line} is
     * the number of newlines before the body starts -- the file line the section's first line is
     * on, for a caller that wants to report positions in the file.
     */
    static Map sections(String code) {
        code = code ?: ''
        [template: section(code, 'template', true),
         script  : section(code, 'script', false),
         style   : section(code, 'style', false)]
    }

    private static Map section(String code, String tag, boolean toLastClose) {
        def m = (code =~ /(?ims)^<${tag}(\s[^>]*)?>/)
        if (!m.find()) return null
        int start = m.end()
        def closes = (code =~ /(?im)^<\/${tag}>/)
        int end = -1
        while (closes.find()) {
            if (closes.start() < start) continue
            end = closes.start()
            if (!toLastClose) break
        }
        if (end < 0) return null
        [attrs: (m.group(1) ?: ''), body: code.substring(start, end), line: code.substring(0, start).count('\n')]
    }

    /** {@code groovy} for {@code <script lang="groovy">}, otherwise {@code js}. JavaScript is the default, as in Vue. */
    static String scriptLang(Map script) {
        ((script?.attrs ?: '') =~ /(?i)lang\s*=\s*["']?groovy/) ? 'groovy' : 'js'
    }

    static boolean isGroovyScript(Map script) { scriptLang(script) == 'groovy' }

    /**
     * The first class the script DECLARES, which is the component. Null when there is none.
     *
     * Comments are stripped and the match is anchored to the start of a line, because the naive
     * scan this replaced took the first {@code class}-then-word ANYWHERE in the section. Two
     * things made that worse than it sounds. There was no leading word boundary, so any word
     * ENDING in the keyword matched -- {@code subclass}, {@code superclass}, {@code metaclass};
     * and an ordinary English sentence in a doc comment is enough:
     *
     * <pre>
     *     /** no class is declared twice *&#47;   ->  "is"
     *     // one class per status                ->  "per"
     *     /** the class Bar is not this one *&#47; ->  "Bar"    (plausible enough to mislead)
     *     /* see subclass rules *&#47;             ->  "rules"
     * </pre>
     *
     * The consequence was silence, not an error: a bundler emits its registration guarded by
     * {@code if (typeof <cls> !== 'undefined')}, so with a wrong name the file transpiles, ships,
     * registers nothing and reports nothing -- the component simply never appears. Measured on
     * 2026-09-15, two of the three Vue-mode files in {@code vue-wrapper-v2} resolved to "for" and
     * "declared" from their own doc comments.
     *
     * Annotations and {@code abstract}/{@code final}/{@code static} modifiers are allowed before
     * the keyword, since a real declaration may carry them.
     */
    static String className(Map script) {
        String src = stripComments(script?.body ?: '')
        def m = (src =~ /(?m)^[ \t]*(?:@\w+(?:\([^)]*\))?[ \t]*)*(?:(?:abstract|final|static)[ \t]+)*\bclass[ \t]+([A-Za-z_$][\w$]*)/)
        m.find() ? m.group(1) : null
    }

    /**
     * Block and line comments out, replaced by a space so tokens either side cannot join.
     * Deliberately not comment-aware about strings: a {@code "/*"} inside a string literal is
     * vanishingly rare in a component script, and erring towards stripping costs at worst a
     * missed declaration (null, which callers already report) rather than a wrong name (silence).
     */
    private static String stripComments(String s) {
        s.replaceAll(/(?s)\/\*.*?\*\//, ' ').replaceAll(/(?m)\/\/[^\n]*/, ' ')
    }

    /**
     * The tag a component registers under: {@code <template name="probe-counter">} when the file
     * says, otherwise the class name in kebab case ({@code InvoiceListComponent} ->
     * {@code invoice-list-component}), which always carries a hyphen and so can never be mistaken
     * for an HTML element.
     */
    static String tag(Map sections, String cls) {
        def m = ((sections?.template?.attrs ?: '') =~ /(?i)\bname\s*=\s*["']([^"']+)["']/)
        if (m.find()) return m.group(1).trim()
        cls?.replaceAll(/([a-z0-9])([A-Z])/, '$1-$2')?.toLowerCase()
    }
}
