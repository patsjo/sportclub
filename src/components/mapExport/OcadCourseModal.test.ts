import { describe, expect, it } from 'vitest';
import { ReplaceableCourse, replacedCourse } from './OcadCourseModal';
import { IOcadCoursePart } from './ocad/ocadCourses';

const parts = (count: number) => Array.from({ length: count }, () => ({}) as IOcadCoursePart);
const existing: ReplaceableCourse[] = [
  { courseId: 1, name: 'Men', difficulty: '', parts: 2 },
  { courseId: 2, name: 'Women', difficulty: '', parts: 2 }
];

describe('replacedCourse', () => {
  it('is the course of the package with the same name and as many parts', () => {
    expect(replacedCourse({ name: ' men ', parts: parts(2) }, existing)?.courseId).toBe(1);
    expect(replacedCourse({ name: 'Women', parts: parts(1) }, existing)).toBeNull();
    expect(replacedCourse({ name: 'H21', parts: parts(2) }, existing)).toBeNull();
  });
});
