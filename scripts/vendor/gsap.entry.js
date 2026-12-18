// Entrada do pacote do GSAP usado pelo site (gerado em assets/vendor/gsap.js
// por `npm run vendor`). Só os plugins que o site usa.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Flip } from 'gsap/Flip';
import { SplitText } from 'gsap/SplitText';

gsap.registerPlugin(ScrollTrigger, Flip, SplitText);
export { gsap, ScrollTrigger, Flip, SplitText };
