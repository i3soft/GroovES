package io.github.i3soft.grooves

import groovy.json.JsonOutput
import groovy.transform.CompileStatic

/**
 * A source map (revision 3) for one generated file over one source.
 *
 * The emitter records {@code [genLine, genCol, srcLine, srcCol]} quadruples, all zero-based, as
 * it writes. This turns them into the standard base64-VLQ {@code mappings} string, one segment
 * per quadruple, with the source's text carried inline in {@code sourcesContent} so the browser
 * needs no second request to show Groovy in the debugger.
 *
 * The product-side emitters delegated this to a {@code sourceMapService} that keystone never
 * carried, so their maps were silently null. This is the same contract, in the platform.
 */
@CompileStatic
class SourceMapV3 {

    private static final String B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

    private static final Comparator<int[]> BY_POSITION = new Comparator<int[]>() {
        int compare(int[] a, int[] b) { a[0] != b[0] ? Integer.compare(a[0], b[0]) : Integer.compare(a[1], b[1]) }
    }

    /** Each mapping is an {@code int[4]} or a four-element list. */
    static String generate(List mappings, String srcName, String src, String genName) {
        int n = mappings == null ? 0 : mappings.size()
        List<int[]> ms = new ArrayList<int[]>(n)
        for (int i = 0; i < n; i++) ms.add(quad(mappings.get(i)))
        // By generated line, then column. The sort is stable, so two mappings at one position
        // keep the order they were recorded in.
        Collections.sort(ms, BY_POSITION)

        def sb = new StringBuilder(n * 6)
        int line = 0, prevGenCol = 0, prevSrcLine = 0, prevSrcCol = 0
        boolean first = true
        for (int[] m : ms) {
            while (line < m[0]) { sb.append(';'); line++; prevGenCol = 0; first = true }
            if (!first) sb.append(',')
            first = false
            vlq(sb, m[1] - prevGenCol); vlq(sb, 0); vlq(sb, m[2] - prevSrcLine); vlq(sb, m[3] - prevSrcCol)
            prevGenCol = m[1]; prevSrcLine = m[2]; prevSrcCol = m[3]
        }

        JsonOutput.toJson([version: 3, file: genName, sources: [srcName], sourcesContent: [src],
                           names: [], mappings: sb.toString()])
    }

    private static int[] quad(Object m) {
        if (m instanceof int[]) return (int[]) m
        List l = (List) m
        [((Number) l.get(0)).intValue(), ((Number) l.get(1)).intValue(), ((Number) l.get(2)).intValue(), ((Number) l.get(3)).intValue()] as int[]
    }

    /** Base64 VLQ, as the source map spec defines it: sign in the low bit, five bits per digit. */
    static String vlq(int value) {
        def out = new StringBuilder()
        vlq(out, value)
        out.toString()
    }

    private static void vlq(StringBuilder out, int value) {
        int v = value < 0 ? (((-value) << 1) | 1) : (value << 1)
        while (true) {
            int digit = v & 31
            v = v >>> 5
            if (v > 0) digit |= 32
            out.append(B64.charAt(digit))
            if (v == 0) break
        }
    }
}
