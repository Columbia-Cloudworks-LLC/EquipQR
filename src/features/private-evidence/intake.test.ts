import { describe, expect, it } from 'vitest';
import { categorize, driveId, extractDates, suggest, type Catalog } from './intake';
import { track, type Summary } from './model';

const target = { subject:'customer' as const,subjectId:'customer1' };
const doc: Summary = {
  ...target, id:'doc', subjectName:'Apex Construction',kind:'liability',title:'Certificate',
  purpose:null,assignedTo:'owner',assignedName:'Owner',revision:2,flagged:false,archived:false,
  version:1,decision:'verify',neededBy:null,expiresOn:null,reviewOn:null,validFrom:null,driveId:'abcdefghijkl',
};
const catalog: Catalog = { hashes:[],records:[
  {...target,name:doc.subjectName,serial:null,lender:null},
  { subject:'equipment',subjectId:'excavator',name:'CAT 320',serial:'EX-014',lender:null },
  { subject:'finance',subjectId:'loanA',name:'CAT 320 · Bank A',serial:'EX-014',lender:'Bank A' },
  { subject:'finance',subjectId:'loanB',name:'CAT 320 · Bank B',serial:'EX-014',lender:'Bank B' },
] };
describe('private document intake', () => {
  it('recognizes a serial and distinguishes the right lender from another loan', () => {
    expect(suggest({name:'EX-014_title.pdf'},catalog,[]).target?.subjectId).toBe('excavator');
    expect(suggest({name:'EX-014_payoff.pdf'},catalog,[]).target).toBeUndefined();
    expect(suggest({name:'EX-014_payoff.pdf',text:'Bank A'},catalog,[]).target?.subjectId).toBe('loanA');
  });
  it('matches reusable coverage and suggests a renewal without approving it', () => {
    const r = suggest({name:'Apex Construction COI 2027.pdf'},catalog,[doc]);
    expect(r.renewal?.id).toBe('doc');
    expect(r.kind).toBe('liability');
    expect(suggest({name:'scan.png',driveId:doc.driveId ?? ''},catalog,[doc]).renewal).toEqual(doc);
    expect(suggest({name:'scan.png',driveId:doc.driveId ?? ''},catalog,[{ ...doc,archived:true }]).renewal).toBeUndefined();
  });
  it('remembers a folder only when the destination still exists', () => {
    const input = {name:'COI.jpg',item:{ id:'inbox',name:'COI.jpg',mime:'image/jpeg',hash:'x',size:8,path:'',parent:'p' }};
    expect(suggest(input,catalog,[],{p:target}).target).toMatchObject(target);
    expect(suggest(input,catalog,[],{p:{...target,subjectId:'gone'}}).target).toBeUndefined();
  });
  it('leaves conflicting dates and malformed dates empty', () => {
    expect(extractDates('Effective date: 01/12/2026 Expires on 2027-01-12')).toEqual({validFrom:'2026-01-12',expiresOn:'2027-01-12'});
    expect(extractDates('Expires 2/30/2026').expiresOn).toBeUndefined();
    expect(extractDates('Expires 2/1/2026 Expires 2/1/2027').expiresOn).toBeUndefined();
  });
  it('fills empty dates from OCR without overwriting a manually entered date', () => {
    const initial = suggest({name:'scan.pdf'},catalog,[]);
    const found = extractDates('Effective 02/12/2026 Expires 12/31/2027');
    const edited = { ...initial.dates,validFrom:'2026-02-10' };
    expect({ ...found,...edited }).toEqual({validFrom:'2026-02-10',expiresOn:'2027-12-31'});
  });
  it('identifies copies already in this shop and duplicates in a batch', () => {
    expect(categorize([{name:'a',hash:'x'},{name:'b',hash:'y'},{name:'c',hash:'y'}],['x'])).toEqual([true,false,true]);
  });
  it('accepts canonical file and folder URLs only and keeps Drive links separate from verified documents', () => {
    expect(driveId('https://drive.google.com/file/d/abcdefghijk/view?usp=sharing')).toBe('abcdefghijk');
    expect(driveId('https://drive.google.com/drive/u/0/folders/abcdefghijk',true)).toBe('abcdefghijk');
    expect(driveId('https://drive.google.com/drive/folders/abcdefghijk')).toBeUndefined();
    expect(driveId('https://example.com/file/d/abcdefghijk/view')).toBeUndefined();
    expect(track({...doc,version:0,decision:null},'2026-11-10').group).toBe('References');
  });
});
