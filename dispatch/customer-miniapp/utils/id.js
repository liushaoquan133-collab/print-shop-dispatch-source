'use strict';
// Identifiers for local demonstrations only, never authentication credentials.
function randomUUID(){return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(c){const r=Math.floor(Math.random()*16);return(c==='x'?r:(r&3)|8).toString(16);});}
module.exports={randomUUID};
