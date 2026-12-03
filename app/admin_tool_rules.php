<?php
require_once __DIR__."/product_colors.php";
/** Rules shared by admin endpoints; UI checks are only feedback. */
function adminWholeNumber(mixed $value, string $label, int $minimum=0): int {
    if ((!is_int($value)&&!is_string($value)) || !preg_match('/^[0-9]+$/D',(string)$value) || filter_var($value,FILTER_VALIDATE_INT)===false || (int)$value<$minimum) throw new InvalidArgumentException($label.' must be a whole number.');
    return (int)$value;
}
function validateCatalogInput(array $data): void {
    foreach(['name'=>255,'category'=>100] as $key=>$limit)if(!is_string($data[$key]??null)||trim($data[$key])===''||mb_strlen($data[$key])>$limit)throw new InvalidArgumentException('A valid '.$key.' is required.');
    foreach(['price'=>99999999,'rating'=>5,'discount_percent'=>100] as $key=>$max){$value=$data[$key]??0;if(is_bool($value)||!is_numeric($value)||!is_finite((float)$value)||(float)$value<0||(float)$value>$max)throw new InvalidArgumentException('Invalid '.$key.'.');}
    adminWholeNumber($data['stock']??null,'Physical stock');
    foreach(['description'=>50000,'product_code'=>100,'location'=>255,'aisle'=>16,'rack'=>16,'bin'=>16] as $key=>$limit)if(isset($data[$key])&&(!is_string($data[$key])||mb_strlen($data[$key])>$limit))throw new InvalidArgumentException('Invalid '.$key.'.');
    if((float)($data['discount_percent']??0)!==floor((float)($data['discount_percent']??0)))throw new InvalidArgumentException('Discount must be a whole percentage.');
    if(!in_array($data['status']??'active',['active','inactive','out_of_stock'],true))throw new InvalidArgumentException('Invalid product visibility.');
    if(!empty($data['sale_ends_at'])){ $date=str_replace('T',' ',(string)$data['sale_ends_at']);$format=strlen($date)===16?'Y-m-d H:i':'Y-m-d H:i:s';$parsed=DateTimeImmutable::createFromFormat('!'.$format,$date,new DateTimeZone('UTC'));if(!$parsed||$parsed->format($format)!==$date)throw new InvalidArgumentException('Invalid sale end date.'); }
    if(!is_array($data['gallery']??[])||count($data['gallery']??[])>8||!is_array($data['variants']??[])||count($data['variants']??[])>100)throw new InvalidArgumentException('Invalid gallery or variants.');
    foreach(['colors','included','specs'] as $key){$value=$data[$key]??'[]';if(is_string($value))$value=json_decode($value,true);if(!is_array($value))throw new InvalidArgumentException('Invalid '.$key.' format.');if($key!=='specs'&&!array_is_list($value))throw new InvalidArgumentException($key.' must be a list.');foreach($value as $entry)if(!is_string($entry)&&!is_numeric($entry))throw new InvalidArgumentException('Invalid '.$key.' entry.');}
    foreach(array_merge([$data['image']??'',$data['directions']??'',$data['datasheet_url']??''],$data['gallery']??[]) as $url){if(!is_string($url)||preg_match('/[\x00-\x1f]/',$url)||str_starts_with($url,'//')||(preg_match('/^[a-z][a-z0-9+.-]*:/i',$url)&&!preg_match('/^(https?:\/\/|data:(image\/(png|jpeg|webp)|application\/pdf);base64,)/i',$url)))throw new InvalidArgumentException('Media must be an HTTP(S) link, local asset, or supported image/PDF upload.');}
    foreach(array_merge([$data['image']??'',$data['directions']??''],$data['gallery']??[]) as $upload)if(str_starts_with($upload,'data:')){$bytes=base64_decode(explode(',',$upload,2)[1]??'',true);if($bytes===false||strlen($bytes)>10*1024*1024||!in_array((new finfo(FILEINFO_MIME_TYPE))->buffer($bytes),['image/jpeg','image/png','image/webp','application/pdf'],true))throw new InvalidArgumentException('Upload must be a valid image or PDF under 10 MB.');}
    $variantIds=[];
    foreach($data['variants']??[] as $variant){if(!is_array($variant))throw new InvalidArgumentException('Invalid variant.');adminWholeNumber($variant['stock_quantity']??0,'Variant stock');if(!empty($variant['id'])){$id=adminWholeNumber($variant['id'],'Variant ID',1);if(isset($variantIds[$id]))throw new InvalidArgumentException('Duplicate variant ID.');$variantIds[$id]=true;}$url=$variant['image_url']??'';if(!is_string($url)||mb_strlen($url)>500||str_starts_with($url,'//')||preg_match('/[\x00-\x1f]/',$url)||(preg_match('/^[a-z][a-z0-9+.-]*:/i',$url)&&!preg_match('/^https?:\/\//i',$url)))throw new InvalidArgumentException('Invalid variant image URL.');$attributes=$variant['attributes']??[];if(is_string($attributes))$attributes=json_decode($attributes,true);if(!is_array($attributes))throw new InvalidArgumentException('Variant attributes must be a JSON object.');if(mb_strlen((string)($variant['sku']??''))>100)throw new InvalidArgumentException('Variant SKU is too long.');if(!is_numeric($variant['price_modifier']??0)||!is_finite((float)($variant['price_modifier']??0))||(float)$data['price']+(float)($variant['price_modifier']??0)<0)throw new InvalidArgumentException('Invalid variant price.');}
    $colors=productColors($data['colors']??[]);$variants=array_values(array_filter($data['variants']??[],fn($v)=>variantColor($v)!==null||(int)($v['stock_quantity']??0)>0));$colored=0;
    foreach($variants as $variant)if(variantColor($variant)!==null)$colored++;
    if(($data['status']??'active')!=='inactive' && (($colored>0&&$colored<count($variants))||(!$colored&&count($colors)>1)))throw new InvalidArgumentException('Give every color option its own variant with color, price and stock before publishing. Save as inactive while configuring.');

}
function assertPickerTransition(string $status, ?string $current, string $target, int $openMissing): bool {
    $current=$current==='shipped'?'dispatched':$current;
    if($current===$target && in_array($status,['processing','shipped','delivered'],true))return false;
    if($status!=='processing')throw new InvalidArgumentException('Only paid orders awaiting fulfilment can enter this step.');
    $required=['received'=>null,'picked'=>'received','dispatched'=>'picked'];
    if(!array_key_exists($target,$required)||$current!==$required[$target])throw new InvalidArgumentException('Complete the previous fulfilment step first.');
    if($target==='dispatched'&&$openMissing>0)throw new InvalidArgumentException('Resolve missing-item reports before dispatching.');
    return true;
}

function validateCategoryInput(array $data): void {
    if(!is_string($data['name']??null)||trim($data['name'])===''||mb_strlen($data['name'])>100)throw new InvalidArgumentException('Category name is required (maximum 100 characters).');
    if(!empty($data['slug'])&&(!is_string($data['slug'])||!preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D',$data['slug'])))throw new InvalidArgumentException('Slug must use lowercase words separated by hyphens.');
    if(isset($data['display_order']))adminWholeNumber($data['display_order'],'Display order');
    foreach(['description'=>4000,'icon'=>50] as $key=>$max)if(isset($data[$key])&&(!is_string($data[$key])||mb_strlen($data[$key])>$max))throw new InvalidArgumentException('Invalid '.$key.'.');
}
