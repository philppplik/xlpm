const id=new URLSearchParams(location.search).get('id');
location.replace(id?'/?view=analytics&id='+encodeURIComponent(id):'/');
