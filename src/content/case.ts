/**
 * Clinical case details. They come only from the real case file.
 * Write the text in `value` and the "يُضاف" marker disappears from the page.
 */
export interface CaseItem {
  label: string;
  value: string | null;
}

export const caseSections: { title: string; notes?: string[]; items: CaseItem[] }[] = [
  {
    title: 'التاريخ السريري',
    items: [
      { label: 'العمر وسبب الإحالة', value: null },
      { label: 'الأعراض ومدتها', value: null },
      { label: 'التاريخ المرضي والعائلي', value: null },
      { label: 'الفحوصات والصور السابقة', value: null },
    ],
  },
  {
    title: 'التقنية',
    items: [
      { label: 'الجهاز والبروب والتردد', value: null },
      { label: 'وضعية المريضة', value: null },
      { label: 'طريقة المسح (مثل المسح حسب اتجاهات الساعة)', value: null },
      { label: 'إعدادات الصورة (Gain وDepth وFocus)', value: null },
    ],
  },
  {
    title: 'النتائج',
    items: [
      { label: 'موقع الملاحظة بالساعة وبعدها عن الحلمة', value: null },
      { label: 'الحجم والوصف', value: null },
      { label: 'تقييم الفاحصة والطبيب', value: null },
      { label: 'الإجراء التالي والنتيجة النهائية إن وجدت', value: null },
    ],
  },
  {
    title: 'التحديات',
    notes: [
      'بعض الكتل والتغيرات صغيرة جدًا أو غير واضحة.',
      'ضغط الحالات والتعب يصعّبون الملاحظة.',
      'الظل أو ضعف جودة الصورة قد يمنع رؤية الأنسجة بوضوح.',
    ],
    items: [{ label: 'تحديات هذه الحالة تحديدًا', value: null }],
  },
];
