import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import io.github.i3soft.grooves.GroovyJsEmitter

// Started by index.js. Each line in is a question and each line out its answer, both JSON.
// It ends when its input does.
def answers = System.out
System.out = System.err

System.in.eachLine('UTF-8') { line ->
    def ask = new JsonSlurper().parseText(line), answer
    try {
        if (ask.runtime) {
            answer = [js: GroovyJsEmitter."RUNTIME_${ask.runtime.toUpperCase()}"]
        } else {
            def emitter = new GroovyJsEmitter(ask.name).withoutRuntime()
            answer = emitter.transpile(ask.source).subMap(['success', 'js', 'map', 'errors', 'warnings'])
            answer.parts = ['meta', 'java', 'time'].findAll { emitter."_$it" }   // the optional runtime parts it uses
        }
    } catch (Throwable t) {
        answer = [success: false, errors: [t.toString()]]
    }
    answers.println(JsonOutput.toJson(answer))
    answers.flush()
}
