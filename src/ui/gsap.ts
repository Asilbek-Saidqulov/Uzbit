import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Flip } from 'gsap/Flip';
import { CustomEase } from 'gsap/CustomEase';
import { useGSAP } from '@gsap/react';

let registered = false;

if (typeof window !== 'undefined' && !registered) {
  gsap.registerPlugin(ScrollTrigger, Flip, CustomEase, useGSAP);
  CustomEase.create('pressProof', 'M0,0 C0.16,1 0.3,1 1,1');
  CustomEase.create('pressInOut', 'M0,0 C0.76,0 0.24,1 1,1');
  registered = true;
}

export const PROOF_EASE = 'pressProof';
export const PROOF_INOUT = 'pressInOut';

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export { gsap, ScrollTrigger, Flip, CustomEase, useGSAP };
