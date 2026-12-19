import { expect, it } from 'vitest';
import { cellFraction, classId } from '../fis/Susceptibility';

it('indexes the north-up Web Mercator image and excludes outside points',()=>{
  const box:[number,number,number,number]=[74,31,75,32];
  expect(cellFraction(box,74,32)).toEqual([0,0]);
  expect(cellFraction(box,75,32)).toBeNull();
  expect(cellFraction(box,74,31)).toBeNull();
  expect(cellFraction(box,74.5,31.5)?.[1]).toBeCloseTo(.50134,4);
});
it('keeps masked and unknown colours out of EI-5',()=>{
  const colors=['2c7bb6','abd9e9','ffffbf','fdae61','d7191c'];
  expect(classId(colors,new Uint8ClampedArray([215,25,28,255]))).toBe(5);
  expect(classId(colors,new Uint8ClampedArray([215,25,28,0]))).toBe(0);
  expect(classId(colors,new Uint8ClampedArray([0,0,0,255]))).toBe(0);
});
