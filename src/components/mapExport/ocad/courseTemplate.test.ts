import { describe, expect, it } from 'vitest';
import { ICoursePrintLayout } from '../../../models/mapExportModel';
import {
  adShownForCourse,
  copiedLayouts,
  courseLayoutsOfTemplate,
  courseLayoutView,
  missingDescriptions,
  templateOfCourse,
  templateWithCourses
} from './courseTemplate';

const place = (x: number) => ({ x, y: 5, rowMm: 6 });

const template: ICoursePrintLayout = {
  scale: 10000,
  paper: 'A4',
  orientation: 'PORTRAIT',
  pages: [
    {
      part: 0,
      x: 1000,
      y: 2000,
      description: null,
      descriptions: { 1: place(10), 2: place(20) },
      courseShifts: { 2: { dx: 50, dy: -30 } },
      ads: [
        { adId: 7, x: 40, y: 60, width: 50, rotation: 0, courses: { 2: { dx: 5, dy: 0, scale: 2, rotation: 10 } } },
        { adId: 8, x: 10, y: 10, width: 20, rotation: 0, hiddenCourses: [2] },
        { adId: 9, x: 30, y: 30, width: 20, rotation: 0, onlyCourse: 2 }
      ]
    }
  ]
};

describe('adShownForCourse', () => {
  it('shows the advertisements of all courses, not the removed ones or of another course', () => {
    expect(adShownForCourse({}, null)).toBe(true);
    expect(adShownForCourse({ onlyCourse: 2 }, null)).toBe(false);
    expect(adShownForCourse({ onlyCourse: 2 }, 2)).toBe(true);
    expect(adShownForCourse({ onlyCourse: 2 }, 1)).toBe(false);
    expect(adShownForCourse({ hiddenCourses: [2] }, 2)).toBe(false);
    expect(adShownForCourse({ hiddenCourses: [2] }, 1)).toBe(true);
  });
});

describe('courseLayoutView', () => {
  it('moves the page and the advertisement for the course and has its control description', () => {
    const page = courseLayoutView(template, 2).pages[0];
    expect([page.x, page.y]).toEqual([1050, 1970]);
    expect(page.description).toEqual(place(20));
    expect(page.ads![0]).toMatchObject({ x: 45, y: 60, width: 100, rotation: 10 });
    // The same indices as the template
    expect(page.ads).toHaveLength(3);
  });

  it('is the template without control descriptions for all courses', () => {
    const page = courseLayoutView(template, null).pages[0];
    expect([page.x, page.y]).toEqual([1000, 2000]);
    expect(page.description).toBeNull();
    expect(page.ads![0]).toMatchObject({ x: 40, width: 50 });
  });
});

describe('courseLayoutsOfTemplate', () => {
  it('is the layout of the course without what only the template has', () => {
    const [first] = courseLayoutsOfTemplate([template], 1);
    expect(first.pages[0].description).toEqual(place(10));
    expect(first.pages[0].ads!.map(ad => ad.adId)).toEqual([7, 8]);
    expect(first.pages[0]).not.toHaveProperty('descriptions');
    expect(first.pages[0]).not.toHaveProperty('courseShifts');
    expect(first.pages[0].ads![0]).not.toHaveProperty('courses');
    const [second] = courseLayoutsOfTemplate([template], 2);
    expect(second.pages[0].ads!.map(ad => ad.adId)).toEqual([7, 9]);
    expect(second.pages[0].ads![1]).not.toHaveProperty('onlyCourse');
    expect([second.pages[0].x, second.pages[0].description?.x]).toEqual([1050, 20]);
  });
});

describe('templateOfCourse and templateWithCourses', () => {
  const course: ICoursePrintLayout = {
    ...template,
    pages: [{ part: 0, x: 1, y: 2, description: place(3), ads: [{ adId: 7, x: 1, y: 1, width: 10, rotation: 0 }] }]
  };

  it('makes a template of the layouts of a course, its control descriptions its own', () => {
    const [made] = templateOfCourse([course], 5);
    expect(made.pages[0].description).toBeNull();
    expect(made.pages[0].descriptions).toEqual({ 5: place(3) });
    expect(missingDescriptions(made, 6).map(p => p.index)).toEqual([0]);
    expect(missingDescriptions(made, 5)).toEqual([]);
  });

  it('removes the changes of the courses that leave', () => {
    const [kept] = templateWithCourses([template], [1]);
    const page = kept.pages[0];
    expect(page.courseShifts).toBeUndefined();
    expect(page.descriptions).toEqual({ 1: place(10) });
    expect(page.ads!.map(ad => ad.adId)).toEqual([7, 8]);
    expect(page.ads![0].courses).toBeUndefined();
    expect(page.ads![1].hiddenCourses).toBeUndefined();
  });

  it('copies the layouts without what only a template has', () => {
    const [copied] = copiedLayouts([template]);
    expect(copied.pages[0]).not.toHaveProperty('descriptions');
    expect(copied.pages[0].ads![2]).not.toHaveProperty('onlyCourse');
  });
});
