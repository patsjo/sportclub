import {
  ICourseDescriptionPlace,
  ICourseLayoutTemplate,
  ICoursePageAd,
  ICoursePrintLayout,
  ICoursePrintPage
} from '../../../models/mapExportModel';

/*
 * A template shared by some courses of a package: the same pages for all of them, each course with its own control
 * descriptions and with changes of its own (a page moved, an advertisement moved, larger, turned, added or removed),
 * kept in the template as the changes of a frame are. Each course is saved with its own layouts made from it.
 */

/**
 * The advertisement is on the pages of the course: not when it was removed for it or belongs to another course. For all
 * courses (null) only the ones of all courses.
 */
export const adShownForCourse = (ad: Pick<ICoursePageAd, 'onlyCourse' | 'hiddenCourses'>, courseId: number | null) =>
  courseId === null
    ? ad.onlyCourse === undefined
    : (ad.onlyCourse === undefined || ad.onlyCourse === courseId) && !ad.hiddenCourses?.includes(courseId);

/** The advertisement as it is for the course: moved, larger and turned for it */
export const courseAd = (ad: ICoursePageAd, courseId: number | null): ICoursePageAd => {
  const shift = courseId === null ? undefined : ad.courses?.[courseId];
  return shift
    ? {
        ...ad,
        x: ad.x + shift.dx,
        y: ad.y + shift.dy,
        width: ad.width * (shift.scale ?? 1),
        rotation: ad.rotation + (shift.rotation ?? 0)
      }
    : ad;
};

/** The control description of the course on the page of a template, null when it has none there */
export const courseDescription = (page: ICoursePrintPage, courseId: number): ICourseDescriptionPlace | null =>
  page.descriptions?.[courseId] ?? null;

/**
 * The layout as it is shown for a course of a template: the pages moved for it, its control descriptions and its
 * advertisements (the same indices as in the template, the ones not on its pages are filtered when they are drawn).
 * For all courses (null) the pages as they are in the template, without control descriptions.
 */
export const courseLayoutView = (layout: ICoursePrintLayout, courseId: number | null): ICoursePrintLayout => ({
  ...layout,
  pages: layout.pages.map(page => {
    const shift = courseId === null ? undefined : page.courseShifts?.[courseId];
    return {
      ...page,
      x: page.x + (shift?.dx ?? 0),
      y: page.y + (shift?.dy ?? 0),
      description: courseId === null ? null : courseDescription(page, courseId),
      ads: page.ads?.map(ad => courseAd(ad, courseId))
    };
  })
});

/** Without what only a template has */
const plainAd = (ad: ICoursePageAd): ICoursePageAd => {
  const plain = { ...ad };
  delete plain.courses;
  delete plain.onlyCourse;
  delete plain.hiddenCourses;
  return plain;
};
const plainPage = (page: ICoursePrintPage): ICoursePrintPage => {
  const plain = { ...page, ads: page.ads?.map(plainAd) };
  delete plain.courseShifts;
  delete plain.descriptions;
  return plain;
};

/** The layouts of a course made from the template, as they are saved for it (and printed) */
export const courseLayoutsOfTemplate = (layouts: ICoursePrintLayout[], courseId: number): ICoursePrintLayout[] =>
  layouts.map(layout => {
    const view = courseLayoutView(layout, courseId);
    return {
      ...view,
      pages: view.pages.map((page, index) =>
        plainPage({
          ...page,
          ads: page.ads?.filter((_, adIndex) => adShownForCourse(layout.pages[index].ads![adIndex], courseId))
        })
      )
    };
  });

/**
 * A template made from the layouts of a course: its control descriptions are its own, the other courses get theirs
 * when the template is opened (missing in descriptions)
 */
export const templateOfCourse = (layouts: ICoursePrintLayout[], courseId: number): ICourseLayoutTemplate['layouts'] =>
  layouts.map(layout => ({
    ...layout,
    pages: layout.pages.map(page => ({
      ...plainPage(page),
      description: null,
      descriptions: { [courseId]: page.description }
    }))
  }));

/**
 * The template with other courses: the ones that leave it lose their changes, the ones that come get their control
 * descriptions when it is opened (missing in descriptions)
 */
export const templateWithCourses = (layouts: ICoursePrintLayout[], courseIds: number[]): ICoursePrintLayout[] => {
  const keep = <T>(record: Record<string, T> | undefined) => {
    if (!record) return undefined;
    const kept = Object.fromEntries(Object.entries(record).filter(([id]) => courseIds.includes(Number(id))));
    return Object.keys(kept).length > 0 ? kept : undefined;
  };
  return layouts.map(layout => ({
    ...layout,
    pages: layout.pages.map(page => ({
      ...page,
      courseShifts: keep(page.courseShifts),
      descriptions: keep(page.descriptions),
      ads: page.ads
        ?.filter(ad => ad.onlyCourse === undefined || courseIds.includes(ad.onlyCourse))
        .map(ad => {
          const hidden = ad.hiddenCourses?.filter(id => courseIds.includes(id));
          return { ...ad, courses: keep(ad.courses), hiddenCourses: hidden?.length ? hidden : undefined };
        })
    }))
  }));
};

/** The layouts of a course copied to another course: its control descriptions are placed again for the other course */
export const copiedLayouts = (layouts: ICoursePrintLayout[]): ICoursePrintLayout[] =>
  layouts.map(layout => ({ ...layout, pages: layout.pages.map(plainPage) }));

/**
 * The pages of a template where a course has no control description yet but another course has one (a course that
 * came to the template), it is placed for the course when the template is opened
 */
export const missingDescriptions = (layout: ICoursePrintLayout, courseId: number) =>
  layout.pages
    .map((page, index) => ({ page, index }))
    .filter(
      ({ page }) =>
        page.descriptions?.[courseId] === undefined &&
        Object.values(page.descriptions ?? {}).some(description => description !== null)
    );
