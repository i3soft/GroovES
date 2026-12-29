import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import io.github.i3soft.grooves.GroovyJsEmitter
import io.github.i3soft.grooves.VueFile
import org.codehaus.groovy.ast.expr.VariableExpression
import org.codehaus.groovy.control.CompilationUnit
import org.codehaus.groovy.control.CompilerConfiguration
import org.codehaus.groovy.control.Phases

// Started by java.js. Each line in is a question and each line out its answer, both JSON.
def answers = System.out
System.out = System.err

/** Classes, their members, and where each method is: lines and columns, from 1. Parses only, like the emitter. */
def inspect = { String source ->
    def config = new CompilerConfiguration()
    config.disabledGlobalASTTransformations = ['groovy.grape.GrabAnnotationTransformation'] as Set
    def unit = new CompilationUnit(config)
    unit.addSource('script.groovy', source)
    unit.compile(Phases.CONVERSION)
    def module = unit.AST.modules[0]
    def place = { n -> [n.lineNumber, n.columnNumber, n.lastLineNumber, n.lastColumnNumber] }
    [classes: module.classes.findAll { !it.script }.collect { c ->
        [name: c.nameWithoutPackage.replaceAll(/.*\$/, ''), extends: c.superClass.name == 'java.lang.Object' ? null : c.superClass.nameWithoutPackage, at: place(c),
         fields: c.fields.findAll { !it.name.contains('$') }.collect { [name: it.name, isStatic: it.static] },
         ctors: c.declaredConstructors.findAll { it.lineNumber > 0 && it.code }.collect { [params: it.parameters*.name, code: place(it.code)] },
         methods: c.methods.findAll { !it.synthetic && it.lineNumber > 0 }.collect { m ->
             [name: m.name, isStatic: m.static, params: m.parameters*.name, rest: m.parameters.any { it.type.array }, at: place(m), code: m.code ? place(m.code) : null,
              typed: !m.dynamicReturnType, native: m.annotations.any { it.classNode.nameWithoutPackage == 'GsNative' }]
         }]
    }, script: module.statementBlock.statements.findAll { it.lineNumber > 0 }.collect { place(it) },
     names: module.statementBlock.statements.findAll { it.hasProperty('expression') && it.expression.hasProperty('leftExpression') && it.expression.leftExpression instanceof VariableExpression }.collect { it.expression.leftExpression.name }.unique()]
}

System.in.eachLine('UTF-8') { line ->
    def ask = new JsonSlurper().parseText(line), answer
    try {
        if (ask.vue) answer = VueFile.sections(ask.vue).script
        else if (ask.inspect) answer = inspect(ask.inspect)
        else if (ask.runtime) answer = [js: GroovyJsEmitter.runtime()]
        else answer = new GroovyJsEmitter('reverse').withoutRuntime().transpile(ask.source).subMap(['success', 'js', 'errors', 'warnings'])
    } catch (Throwable t) {
        answer = [success: false, errors: [t.toString()]]
    }
    answers.println(JsonOutput.toJson(answer))
    answers.flush()
}
