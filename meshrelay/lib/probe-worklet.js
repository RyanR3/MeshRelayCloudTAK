/* global AudioWorkletProcessor, registerProcessor */
// Does nothing: it only proves that a worklet file served by CloudTAK can be loaded.
registerProcessor('meshrelay-probe-file', class extends AudioWorkletProcessor {
    process() {
        return false;
    }
});
