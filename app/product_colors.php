<?php
/** Catalog colors are authoritative inventory attributes, never arbitrary order notes. */
function variantColor(array $variant): ?string {
    $attributes=$variant['attributes']??[];
    if(is_string($attributes))$attributes=json_decode($attributes,true);
    if(!is_array($attributes))throw new InvalidArgumentException('Invalid variant attributes.');
    $color=null;
    foreach($attributes as $key=>$value){
        if(!in_array(strtolower(trim((string)$key)),['color','colour'],true))continue;
        if(!is_string($value)||trim($value)===''||strlen(trim($value))>80||preg_match('/[\x00-\x1f]/',$value))throw new InvalidArgumentException('Variant color must be a name of 1–80 characters.');
        $value=trim($value);
        if($color!==null&&strcasecmp($color,$value)!==0)throw new InvalidArgumentException('Conflicting variant colors.');
        $color=$value;
    }
    return $color;
}
function productColors(mixed $colors): array {
    if(is_string($colors))$colors=json_decode($colors,true);
    if(!is_array($colors))return [];
    $unique=[];
    foreach($colors as $color){if(!is_string($color)||trim($color)===''||strlen(trim($color))>80||preg_match('/[\x00-\x1f]/',$color))throw new InvalidArgumentException('Invalid product color.');$unique[strtolower(trim($color))]=trim($color);}
    return array_values($unique);
}
function checkoutSelectedColor(PDO $pdo,array $item,?array $variant,bool $lock=false): ?string {
    $color=$variant ? variantColor($variant) : null;
    if($color===null){
        if($variant){$options=$pdo->prepare('SELECT attributes FROM product_variants WHERE product_id=?'.($lock?' FOR UPDATE':''));$options->execute([$item['id']]);foreach($options->fetchAll(PDO::FETCH_ASSOC) as $option)if(variantColor($option)!==null)throw new InvalidArgumentException('This variant needs its own color before purchase.');}
        $q=$pdo->prepare('SELECT colors FROM products WHERE id=?'.($lock?' FOR UPDATE':''));$q->execute([$item['id']]);$colors=productColors($q->fetchColumn());
        if(count($colors)>1)throw new InvalidArgumentException('Color options need individual variants before this product can be purchased.');
        $color=$colors[0]??null;
    }
    $requested=$item['selected_color']??null;
    if($requested!==null&&($color===null||strcasecmp($requested,$color)!==0))throw new InvalidArgumentException('The selected color does not match this product variant. Please select the option again.');
    return $color;
}
