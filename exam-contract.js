export function validateImport(data,books) {
  if(data?.type!=='ONLYONE_VOCA_DATA_V1'||typeof data.nonce!=='string'||!data.nonce.length||data.nonce.length>128||!Array.isArray(data.students)||data.students.length<1||data.students.length>100)return false;
  return data.students.every(item=>{
    if(!item||typeof item.name!=='string'||!item.name.trim()||item.name.length>50||!Object.prototype.hasOwnProperty.call(books,item.bookId)||!Array.isArray(item.names)||!item.names.length||item.names.length>80||item.names.some(x=>typeof x!=='string'||!x.trim()||x.length>90)||typeof item.examDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(item.examDate)||(item.school!==undefined&&(typeof item.school!=='string'||item.school.length>100)))return false;
    const d=new Date(item.examDate+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===item.examDate;
  });
}
