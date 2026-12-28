import { Todo } from '../components/ui';
import { caseSections } from '../content/case';

export const CaseSection = () => (
  <section className="band" id="case">
    <div className="wrap">
      <p className="part">الجزء الأول</p>
      <h2>عرض الحالة</h2>
      <p className="intro">
        تفاصيل الحالة غير متوفرة عندنا، فتركنا مكانها واضحًا لتُضاف من ملف الحالة. ما كتبنا أي معلومة سريرية من عندنا.
      </p>
      <div className="case">
        {caseSections.map(({ title, notes = [], items }) => (
          <section key={title}>
            <h3>{title}</h3>
            <ul>
              {notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
              {items.map(({ label, value }) => (
                <li key={label}>
                  {value ? (
                    <>
                      <b>{label}:</b> {value}
                    </>
                  ) : (
                    <Todo>{label}</Todo>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  </section>
);
