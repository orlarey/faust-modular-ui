// The groups: rows, columns, tabs.
declare name "Channel strip";
import("stdfaust.lib");

process = vgroup("Channel strip", tgroup("[0]", vgroup("[0]Equalizer", low, high), dynamics, hgroup("[2]Echo", time, feedback)), hgroup("[1]Output", pan, volume, mute))
with {
    low = hgroup("[0]Low", vslider("[0]Freq[style:knob][unit:Hz]", 120, 20, 500, 1), vslider("[1]Gain[style:knob][unit:dB]", 0, -24, 24, 0.1));
    high = hgroup("[1]High", vslider("[0]Freq[style:knob][unit:Hz]", 6000, 1000, 16000, 1), vslider("[1]Gain[style:knob][unit:dB]", 0, -24, 24, 0.1), vslider("[2]Q[style:knob]", 0.7, 0.1, 10, 0.1));
    dynamics = vgroup("[1]Dynamics", hslider("[0]Threshold[unit:dB]", -18, -60, 0, 0.1), hslider("[1]Ratio", 4, 1, 20, 0.1), checkbox("[2]Soft knee"), checkbox("[3]Lookahead"));
    time = vslider("[0]Time[style:knob][unit:ms]", 350, 1, 2000, 1);
    feedback = vslider("[1]Feedback[style:knob]", 0.4, 0, 0.99, 0.01);
    pan = vslider("[0]Pan[style:knob]", 0, -1, 1, 0.01);
    volume = hslider("[1]Volume[unit:dB]", -6, -60, 6, 0.1);
    mute = checkbox("[2]Mute");
};
