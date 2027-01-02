declare name "Scope";
import("stdfaust.lib");

// The wave and the spectrum of the input. An image starts on a crossing of the threshold, at most once for each
// duration shown. The drawing follows two settings by their names: [span:Time] and [level:Threshold].
process = _ <: attach(_, tgroup("View", (wave, spectrum) :> _));

wave = vgroup("[0]Waveform", capture)
with {
    capture(x) = (start(x), x) : graph("[9]Wave[span:Time][level:Threshold]", 1024, -1, 1);
    start(x) = (x > threshold) & (x' <= threshold) & (since > time * ma.SR / 1000);
    since = (+(1) : %(ma.SR)) ~ _;
    time = hslider("[1]Time[unit:ms]", 10, 1, 20, 0.1);
    threshold = hslider("[2]Threshold", 0, -1, 1, 0.01);
};
spectrum = vgroup("[1]Spectrum", (1, _) : graph("[9]Spectrum[style:spectrum]", 4096, -1, 1));
