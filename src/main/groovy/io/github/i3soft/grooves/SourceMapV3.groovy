package io.github.i3soft.grooves

import groovy.json.JsonOutput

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
class SourceMapV3 {

    private static final String B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

    static String generate(List mappings, String srcName, String src, String genName) {
        def byLine = new TreeMap<Integer, List>()
        (mappings ?: []).each { m -> byLine.computeIfAbsent(m[0] as int) { [] } << m }
        int maxLine = byLine.isEmpty() ? -1 : byLine.lastKey()

        def sb = new StringBuilder()
        int prevSrcLine = 0, prevSrcCol = 0
        for (int ln = 0; ln <= maxLine; ln++) {
            if (ln > 0) sb.append(';')
            def segs = byLine[ln]
            if (!segs) continue
            int prevGenCol = 0
            boolean first = true
            segs.sort(false) { a, b -> (a[1] as int) <=> (b[1] as int) }.each { m ->
                if (!first) sb.append(',')
                first = false
                int genCol = m[1] as int, srcLine = m[2] as int, srcCol = m[3] as int
                sb.append(vlq(genCol - prevGenCol)).append(vlq(0))
                  .append(vlq(srcLine - prevSrcLine)).append(vlq(srcCol - prevSrcCol))
                prevGenCol = genCol; prevSrcLine = srcLine; prevSrcCol = srcCol
            }
        }

        JsonOutput.toJson([version: 3, file: genName, sources: [srcName], sourcesContent: [src],
                           names: [], mappings: sb.toString()])
    }

    /** Base64 VLQ, as the source map spec defines it: sign in the low bit, five bits per digit. */
    static String vlq(int value) {
        int v = value < 0 ? (((-value) << 1) | 1) : (value << 1)
        def out = new StringBuilder()
        while (true) {
            int digit = v & 31
            v = v >>> 5
            if (v > 0) digit |= 32
            out.append(B64.charAt(digit))
            if (v == 0) break
        }
        out.toString()
    }
}
