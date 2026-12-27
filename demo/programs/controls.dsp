// Every control of Faust, with every style.
declare name "All the controls";
import("stdfaust.lib");

process = hgroup("All the controls", hgroup("[0]Continuous", knob, small, sliders, tall), hgroup("[1]Choices", switches, choices), hgroup("[2]Levels", levels))
with {
    knob = vslider("[0]Cutoff[style:knob][unit:Hz][scale:log][tooltip:A double click sets it back]", 1000, 20, 20000, 1);
    small = vslider("[1]Big[style:knob][size:0.5]", 0.5, 0, 1, 0.01);
    sliders = vgroup("[2]", hslider("[0]Pan", 0, -1, 1, 0.01), hslider("[1]Time[unit:ms]", 120, 1, 2000, 1), nentry("[2]Voices", 4, 1, 16, 1));
    tall = vslider("[3]Gain[unit:dB]", -6, -60, 12, 0.1);
    switches = vgroup("[0]", button("[0]Gate"), checkbox("[1]Bypass"));
    choices = vgroup("[1]", hslider("[0]Wave[style:menu{'sine':0;'triangle':1;'square':2}]", 1, 0, 2, 1), hslider("[1]Mode[style:radio{'clip':0;'fold':1}]", 0, 0, 1, 1)),
              nentry("[2]Slope[style:radio{'6 dB':0;'12 dB':1;'24 dB':2}]", 1, 0, 2, 1);
    levels = vgroup("[0]", lfo(0.3) : hbargraph("[0]Position", -1, 1), (lfo(0.2) * 25 - 25 : hbargraph("[1]Level[unit:dB]", -60, 6)), (lfo(0.5) : hbargraph("[2]Number[style:numerical]", -1, 1))),
             (lfo(0.25) * 30 - 24 : vbargraph("[1]Out[unit:dB]", -60, 6)),
             vgroup("[2]", (lfo(1) : max(0) : hbargraph("[0]Clock[style:led]", 0, 1)), (lfo(0.25) * 30 - 24 : vbargraph("[1]Peak[style:led][unit:dB]", -60, 6)));
    lfo(f) = os.osc(f);
};
